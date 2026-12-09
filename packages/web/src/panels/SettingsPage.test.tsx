import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelId } from '../appConfig.js';
import { STORAGE_KEYS } from '../appConfig.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { render } from '../testing/render.js';
import { PanelToggles, SettingsPage, type SettingsPageProps } from './SettingsPage.js';

const noMap = (p: PanelId) => p !== 'map';
const ALL_ON = { map: true, inventory: true, missions: true, reference: true, chat: true };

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
        panels: ALL_ON,
        panelAvailable: noMap,
        onChangePanels: () => undefined,
        sharePreset: 'all',
        onChangeSharePreset: () => undefined,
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

describe('settings for a game without a map', () => {
    it('leaves the map out of the panel toggles', () => {
        const page = render(
            <PanelToggles
                panels={ALL_ON}
                panelAvailable={noMap}
                onChangePanels={() => undefined}
            />,
        );
        expect(page.button(/^Map/)).toBeUndefined();
        expect(page.button(/^Inventory/)).toBeDefined();
    });
});

describe('SettingsPage', () => {
    beforeEach(() => localStorage.clear());

    it('lists its sections in order, closed while connected', () => {
        expect(heads(settings())).toEqual([
            ['Connection', 'false'],
            ['Panels', 'false'],
            ['Plugins', 'false'],
            ['Share with another device', 'false'],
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
        r.click(r.button(/^Panels/));
        expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.settingsOpen) ?? '[]')).toEqual([
            'panels',
        ]);
        expect(heads(settings())[1]).toEqual(['Panels', 'true']);
    });

    it('counts the panels shown, and keeps Settings always shown, with no switch', () => {
        const r = settings({ panels: { ...ALL_ON, chat: false } });
        expect(r.container.querySelector('.settings-card .ref-acc-badge')?.textContent).toBe(
            'Connected',
        );
        r.click(r.button(/^Panels/));
        expect(r.text()).toContain('3 shown');
        const fixed = r.container.querySelector('.panel-toggle-row.is-fixed');
        expect(fixed?.textContent).toContain('Always shown');
        expect(fixed?.tagName).toBe('DIV');
    });

    it("names each panel as the plates do, else the app's name for it", () => {
        const r = settings({ panelTitles: { reference: 'Quest' } });
        r.click(r.button(/^Panels/));
        const names = [...r.container.querySelectorAll('.panel-toggle-title > span')];
        expect(names.map(n => n.textContent)).toEqual([
            'Inventory',
            'Missions',
            'Quest',
            'Chat',
            'Settings',
        ]);
    });
});
