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
        pairingToken: '',
        onChangePairingToken: () => undefined,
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

    it('SETTINGS-03: opens Connection by itself while not connected, with the token field when one is needed', () => {
        const r = settings({ connStatus: 'unauthorized' });
        expect(heads(r)[0]).toEqual(['Connection', 'true']);
        expect(r.container.querySelector('[aria-label="Server access token"]')).not.toBeNull();
    });

    it('SETTINGS-03: opens Connection by itself while no game runs', () => {
        expect(heads(settings({ isGameRunning: false }))[0]).toEqual(['Connection', 'true']);
    });

    it('SETTINGS-04: warns an unpaired screen in Connection, and only when the daemon says so', () => {
        const unpaired = {
            ...plugins,
            data: {
                plugins: [],
                job: null,
                hidden: [],
                refused: [],
                installError: null,
                paired: false,
            },
        };
        const r = settings({ plugins: unpaired });
        r.click(r.button(/^Connection/));
        expect(r.container.querySelector('#settings-connection')?.textContent).toContain(
            "isn't paired",
        );
        /* unknown (not loaded yet) isn't unpaired */
        localStorage.clear();
        const unknown = settings();
        unknown.click(unknown.button(/^Connection/));
        expect(unknown.container.querySelector('#settings-connection')?.textContent).not.toContain(
            'paired',
        );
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
