import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../appConfig.js';
import { settingsForKind } from '../ai-settings.js';
import { emptyUsage } from '../llm-usage.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { render } from '../testing/render.js';
import { SettingsPage, type SettingsPageProps } from './SettingsPage.js';

const plugins: PluginsApi = {
    data: null,
    error: null,
    setFeature: vi.fn(async () => {}),
    startJob: vi.fn(async () => {}),
    cancelJob: vi.fn(async () => {}),
    preview: vi.fn(() => Promise.reject(new Error('not looked up'))),
    install: vi.fn(() => Promise.resolve()),
    update: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    setHidden: vi.fn(async () => {}),
    setAutoUpdate: vi.fn(async () => {}),
};

function settings(over: Partial<SettingsPageProps> = {}) {
    const props: SettingsPageProps = {
        titleStrip: null,
        connStatus: 'live',
        isGameRunning: true,
        gameId: 'doom',
        gameTitle: 'Doom',
        connectedClients: 1,
        stayAwakeOn: false,
        onToggleStayAwake: () => undefined,
        llmSettings: settingsForKind('anthropic', 'pc.local'),
        onChangeLlmSettings: () => undefined,
        aiUsage: emptyUsage(new Date()),
        chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: () => undefined,
        plugins,
        ...over,
    };
    return render(<SettingsPage {...props} />);
}

const heads = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll<HTMLButtonElement>('.settings-card > .ref-acc-head')].map(
        b => [b.querySelector('.ref-acc-title')?.textContent, b.getAttribute('aria-expanded')],
    );

describe('SettingsPage', () => {
    beforeEach(() => localStorage.clear());

    it('SETTINGS-01: lists its sections in order, closed while connected', () => {
        expect(heads(settings())).toEqual([
            ['Connection', 'false'],
            ['Plugins', 'false'],
            ['Share with another device', 'false'],
            ['This screen', 'false'],
            ['Chat AI', 'false'],
            ['About', 'false'],
        ]);
    });

    it('SETTINGS-03: opens Connection by itself while not connected', () => {
        expect(heads(settings({ connStatus: 'offline' }))[0]).toEqual(['Connection', 'true']);
    });

    it('SETTINGS-23: asks for no token and speaks of no pairing, offline or connected', () => {
        for (const connStatus of ['offline', 'live'] as const) {
            localStorage.clear();
            const r = settings({ connStatus });
            for (const head of ['Connection', 'Plugins', 'Share']) {
                r.click(r.button(new RegExp(`^${head}`)));
            }
            expect(r.container.querySelector('input[type="password"]')).toBeNull();
            expect(r.container.textContent).not.toMatch(/token|paired|pair this/i);
        }
    });

    it('SETTINGS-36: opens Chat AI by itself, marked, while a set-up AI has no usage limit', () => {
        const keyed = { ...settingsForKind('anthropic', 'pc.local'), apiKey: 'sk-ant-api03-k' };
        const r = settings({ llmSettings: keyed });
        expect(heads(r)[4]).toEqual(['Chat AI', 'true']);
        const badge = r.container
            .querySelectorAll('.settings-card')[4]
            ?.querySelector('.ref-acc-badge');
        expect(badge?.textContent).toBe('Limit needed');
        localStorage.clear();
        const limited = settings({ llmSettings: { ...keyed, tokensPerDay: 1000 } });
        expect(heads(limited)[4]).toEqual(['Chat AI', 'false']);
        expect(limited.container.textContent).not.toContain('Limit needed');
    });

    it('SETTINGS-03: opens Connection by itself while no game runs', () => {
        expect(heads(settings({ isGameRunning: false }))[0]).toEqual(['Connection', 'true']);
    });

    it('SETTINGS-03: remembers which sections were open, on this device', () => {
        const r = settings();
        r.click(r.button(/^Plugins/));
        expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.settingsOpen) ?? '[]')).toEqual([
            'plugins',
        ]);
        expect(heads(settings())[1]).toEqual(['Plugins', 'true']);
    });

    it('SETTINGS-08: has no page switches, and shows the QR code in a pop-up that closes', () => {
        const r = settings();
        expect(r.container.querySelector('.panel-toggle-row')).toBeNull();
        r.click(r.button(/^Share/));
        expect(r.container.querySelector('.share-qr')).toBeNull();
        r.click(r.button('Show QR code'));
        const sheet = r.container.querySelector('[role="dialog"]');
        expect(sheet?.getAttribute('aria-label')).toBe('Share with another device');
        expect(sheet?.querySelector('.share-qr')).not.toBeNull();
        expect(sheet?.textContent).not.toContain('panels=');
        r.click(
            r.container.querySelector<HTMLElement>('[role="dialog"] [aria-label="Close"]') ??
                undefined,
        );
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
    });

    it('SETTINGS-08: offers Copy link, and closes the QR pop-up with Esc or a tap outside it', () => {
        const r = settings();
        r.click(r.button(/^Share/));
        expect(r.button('Copy link')).toBeDefined();
        r.click(r.button('Show QR code'));
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        });
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        r.click(r.button('Show QR code'));
        /* a tap on the sheet itself keeps it */
        r.click(r.container.querySelector<HTMLElement>('[role="dialog"]') ?? undefined);
        expect(r.container.querySelector('[role="dialog"]')).not.toBeNull();
        r.click(r.container.querySelector<HTMLElement>('.settings-backdrop') ?? undefined);
        expect(r.container.querySelector('[role="dialog"]')).toBeNull();
    });

    it('SETTINGS-22: says under the link, and under the QR code, that anyone on the network can see and change it', () => {
        const words =
            'This connection is unsecured: anyone on your local network or Wi-Fi can see what ' +
            'GameSlate shows and change it (pins, plugins, map builds), and a plugin installed from ' +
            'here can read files on the PC. Your AI key is never sent to the PC.';
        const r = settings();
        r.click(r.button(/^Share/));
        const share = r.container.querySelector('#settings-share');
        expect(share?.textContent?.replace(/\s+/g, ' ')).toContain(words);
        r.click(r.button('Show QR code'));
        const sheet = r.container.querySelector('[role="dialog"]');
        const shown = [...(sheet?.children ?? [])].map(c => c.className);
        /* under the QR code and the link it shows */
        expect(shown.indexOf('qr-help share-unsecured')).toBeGreaterThan(
            shown.indexOf('share-url'),
        );
        expect(sheet?.textContent?.replace(/\s+/g, ' ')).toContain(words);
    });

    it('SETTINGS-07: keeps the screen awake from its own section, and says so on its card', () => {
        const onToggleStayAwake = vi.fn();
        const r = settings({ onToggleStayAwake });
        r.click(r.button(/^This screen/));
        r.click(r.button(/Keep the screen awake/));
        expect(onToggleStayAwake).toHaveBeenCalledOnce();
        const awake = [
            ...settings({ stayAwakeOn: true }).container.querySelectorAll('.ref-acc-head'),
        ].find(h => h.textContent?.startsWith('This screen'));
        expect(awake?.querySelector('.ref-acc-badge')?.textContent).toBe('Awake');
    });
});
