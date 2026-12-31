import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsForKind } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { consentState, prompt } from '../testing/consent.js';
import { pairingApi } from '../testing/pairing.js';
import { render } from '../testing/render.js';
import { hashOfPlace } from '../settings/settings-route.js';
import { NeedsYouPage } from './NeedsYouPage.js';
import { SettingsPage, type SettingsPageProps } from './SettingsPage.js';

const pluginsApi = (data: object | null): PluginsApi => ({ data, error: null }) as never;
const withGame = (maps: object, over: object = {}) =>
    pluginsApi({
        plugins: [
            {
                id: 'soh',
                name: 'Ship',
                version: '1.0.0',
                installed: null,
                files: { lines: [], grants: [], accepted: true, problem: null },
                games: [{ id: 'mm', title: 'Majora', blocked: false, maps, ...over }],
            },
        ],
        job: null,
        hidden: [],
        known: [],
        refused: [],
        installError: null,
        foldersError: null,
        reading: [],
        blocks: { problem: null, games: [], folders: [] },
    });

function props(over: Partial<SettingsPageProps> = {}): SettingsPageProps {
    return {
        titleStrip: null,
        connStatus: 'live',
        isGameRunning: false,
        gameId: 'doom',
        gameTitle: 'Doom',
        connectedClients: 1,
        stayAwakeOn: false,
        stayAwakeHeld: false,
        onToggleStayAwake: () => undefined,
        llmSettings: settingsForKind('anthropic', 'pc.local'),
        onChangeLlmSettings: () => undefined,
        aiUsage: emptyUsage(new Date()),
        onReplyUsage: () => undefined,
        onStartChat: () => undefined,
        chatTabHidden: false,
        tabs: { offered: ['map'], rules: { hidden: [], aiSetUp: true }, onToggle: () => undefined },
        chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: () => undefined,
        plugins: pluginsApi(null),
        pairing: pairingApi(),
        spoilers: {
            gameTitle: 'Doom',
            level: 'left',
            revealed: 0,
            onLevel: () => undefined,
            onHideRevealed: () => undefined,
        },
        ...over,
    };
}
const FAILED = { state: 'none', lastBuildFailed: true };
const buttons = (c: HTMLElement) =>
    [...c.querySelectorAll('.needs-row button')].map(b => b.textContent);

afterEach(() => {
    window.localStorage.clear();
    window.location.hash = '';
});

describe('the Needs you page', () => {
    it('SETTINGS-341: has its own address, breadcrumbs and no row in the home list', () => {
        expect(hashOfPlace('needs')).toBe('#settings/needs');
        window.location.hash = '#settings/needs';
        const r = render(<SettingsPage {...props()} />);
        expect(r.container.querySelector('.settings-page-title')?.textContent).toBe('Needs you');
        const crumbs = r.container.querySelector('nav')?.textContent ?? '';
        expect(crumbs).toContain('Settings');
        expect(crumbs).toContain('Needs you');
        r.unmount();
        window.location.hash = '#settings';
        const home = render(<SettingsPage {...props()} />);
        expect(home.container.querySelector('.settings-row[data-page="needs"]')).toBeNull();
        home.unmount();
    });

    it('SETTINGS-348: with nothing waiting it says so, with no row, number or dot', () => {
        window.location.hash = '#settings/needs';
        const r = render(<SettingsPage {...props()} />);
        expect(r.container.querySelector('.needs-empty')?.textContent).toContain(
            'Nothing needs you.',
        );
        expect(r.container.querySelector('.needs-row')).toBeNull();
        expect(r.container.querySelector('.settings-dot')).toBeNull();
        r.unmount();
    });

    it('SETTINGS-344: a row is labelled by its title whatever its key holds, spaces included', () => {
        const rows = ['build:soh/mm 1', 'build:a b/c d'].map(key => ({
            key,
            title: `Title of ${key}`,
            why: 'why',
            page: 'plugins' as const,
            action: 'Open',
        }));
        const r = render(
            <NeedsYouPage rows={rows} onGo={() => undefined} onDismiss={() => undefined} />,
        );
        const items = [...r.container.querySelectorAll('.needs-row')];
        expect(items).toHaveLength(2);
        const ids = new Set<string>();
        for (const row of items) {
            const id = row.getAttribute('aria-labelledby') ?? '';
            expect(id).not.toMatch(/\s/);
            const title = r.container.querySelector(`[id="${id}"]`);
            expect(title?.textContent).toBe(row.querySelector('.needs-title')?.textContent);
            ids.add(id);
        }
        expect(ids.size).toBe(2);
        r.unmount();
    });

    it('SETTINGS-344: a row has a mark and the word, what waits, one solid red next step and no tooltip', () => {
        window.location.hash = '#settings/needs';
        const r = render(<SettingsPage {...props({ plugins: withGame(FAILED) })} />);
        const row = r.container.querySelector('.needs-row');
        expect(row?.querySelector('.needs-state')?.textContent).toBe('● Waiting on you');
        expect(row?.querySelector('.needs-state .settings-dot')).not.toBeNull();
        expect(row?.querySelector('.needs-title')?.textContent).toContain('Majora');
        expect(row?.querySelectorAll('.settings-btn-next')).toHaveLength(1);
        expect(row?.querySelector('.settings-btn-next')?.textContent).toBe('Try again');
        expect(row?.querySelector('[title]')).toBeNull();
        expect(row?.querySelector('svg')).toBeNull();
        r.unmount();
    });

    it('SETTINGS-342: lists the PC’s first-time read question beside a failed build', () => {
        window.location.hash = '#settings/needs';
        const consent = consentState({ prompts: [prompt()] });
        const r = render(<SettingsPage {...props({ consent, plugins: withGame(FAILED) })} />);
        expect(buttons(r.container)).toEqual(['Answer', 'Dismiss', 'Try again', 'Dismiss']);
        r.unmount();
    });

    it('SETTINGS-343: a game blocked on purpose adds no row', () => {
        window.location.hash = '#settings/needs';
        const r = render(
            <SettingsPage {...props({ plugins: withGame(FAILED, { blocked: true }) })} />,
        );
        expect(r.container.querySelector('.needs-row')).toBeNull();
        r.unmount();
    });

    it("SETTINGS-344: Try again opens the failed game's own page, where its build button is, not the plugin's", async () => {
        window.location.hash = '#settings/needs';
        const r = render(
            <SettingsPage
                {...props({ plugins: withGame(FAILED, { sources: [], unoffered: [] }) })}
            />,
        );
        await act(async () => {
            r.click(r.button('Try again'));
            await new Promise(done => setTimeout(done, 0));
        });
        expect(window.location.hash).toBe('#settings/games/mm');
        expect(r.container.querySelector('.needs-row')).toBeNull();
        expect(r.container.querySelector('.settings-page-title')?.textContent).toBe('Majora');
        r.unmount();
    });

    it('SETTINGS-345: Dismiss is outlined and words only, and clears the row, the home item and the dot at once', () => {
        window.location.hash = '#settings/needs';
        const r = render(<SettingsPage {...props({ plugins: withGame(FAILED) })} />);
        const dismiss = r.container.querySelector<HTMLElement>('.needs-row .settings-btn-plain');
        expect(dismiss?.textContent).toBe('Dismiss');
        r.click(dismiss ?? undefined);
        expect(r.container.querySelector('.needs-row')).toBeNull();
        expect(r.container.textContent).toContain('Nothing needs you.');
        r.unmount();
        window.location.hash = '#settings';
        const home = render(<SettingsPage {...props({ plugins: withGame(FAILED) })} />);
        expect(home.container.querySelector('.settings-need')).toBeNull();
        expect(home.container.querySelector('.settings-dot')).toBeNull();
        home.unmount();
    });

    it('SETTINGS-341: the home list shows the same rows and a link to the page', () => {
        window.location.hash = '#settings';
        const r = render(<SettingsPage {...props({ plugins: withGame(FAILED) })} />);
        expect(r.container.querySelectorAll('.settings-need')).toHaveLength(1);
        const all = r.container.querySelector('.settings-need-all');
        expect(all?.getAttribute('href')).toBe('#settings/needs');
        r.unmount();
    });

    it('SETTINGS-349: the row the item leads to wears the amber dot and the word', () => {
        window.location.hash = '#settings';
        const r = render(<SettingsPage {...props({ plugins: withGame(FAILED) })} />);
        const row = r.container.querySelector('.settings-row[data-page="games"]');
        expect(row?.querySelector('.settings-dot')?.textContent).toContain('Needs you');
        r.unmount();
    });
});

describe('NeedsYouPage rows', () => {
    it('SETTINGS-344: each row’s buttons send its own page and key', () => {
        const onGo = vi.fn();
        const onDismiss = vi.fn();
        const r = render(
            <NeedsYouPage
                rows={[
                    {
                        key: 'app:ready:2.0.0',
                        title: 'T',
                        why: 'W',
                        page: 'updates',
                        action: 'Install',
                    },
                ]}
                onGo={onGo}
                onDismiss={onDismiss}
            />,
        );
        const [next, dismiss] = [...r.container.querySelectorAll('button')];
        r.click(next);
        r.click(dismiss);
        expect(onGo).toHaveBeenCalledWith('updates');
        expect(onDismiss).toHaveBeenCalledWith('app:ready:2.0.0');
        r.unmount();
    });
});
