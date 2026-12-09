import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../appConfig.js';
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
        connStatus: 'live',
        isGameRunning: true,
        gameId: 'doom',
        gameTitle: 'Doom',
        connectedClients: 1,
        stayAwakeOn: false,
        onToggleStayAwake: () => undefined,
        pairingToken: '',
        onChangePairingToken: () => undefined,
        llmSettings: { provider: 'anthropic', model: '', apiKey: '' },
        onChangeLlmSettings: () => undefined,
        serverLlm: { available: false },
        chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: () => undefined,
        showAdvancedAi: false,
        onToggleAdvancedAi: () => undefined,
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

    it('lists its sections in order, closed while connected', () => {
        expect(heads(settings())).toEqual([
            ['Connection', 'false'],
            ['Plugins', 'false'],
            ['Share with another device', 'false'],
            ['This screen', 'false'],
            ['Chat AI', 'false'],
        ]);
    });

    it('opens Connection by itself while not connected, with the token field when one is needed', () => {
        const r = settings({ connStatus: 'unauthorized' });
        expect(heads(r)[0]).toEqual(['Connection', 'true']);
        expect(r.container.querySelector('[aria-label="Server access token"]')).not.toBeNull();
    });

    it('remembers which sections were open, on this device', () => {
        const r = settings();
        r.click(r.button(/^Plugins/));
        expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.settingsOpen) ?? '[]')).toEqual([
            'plugins',
        ]);
        expect(heads(settings())[1]).toEqual(['Plugins', 'true']);
    });

    it('has no page switches, and shows the QR code in a pop-up that closes', () => {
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

    it('keeps the screen awake from its own section, and says so on its card', () => {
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
