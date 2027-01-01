import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type NetworkAccessResponse, type UpdatesResponse } from '@mabelguide/sdk';
import { settingsForKind } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { heldPc } from '../testing/heldPc.js';
import { pairingApi } from '../testing/pairing.js';
import { knownPlugin, pluginsApi, pluginView } from '../testing/plugins.js';
import { render, spokenText } from '../testing/render.js';
import { hashOfPlace, SETTINGS_PAGES } from '../settings/settings-route.js';
import { CORE_VERSION } from '../connection/version.js';
import { SettingsPage, type SettingsPageProps } from './SettingsPage.js';

const plugins: PluginsApi = {
    data: null,
    error: null,
    startJob: vi.fn(async () => {}),
    cancelJob: vi.fn(async () => {}),
    blockGame: vi.fn(async () => {}),
    isSaving: () => false,
    blockFolder: vi.fn(async () => {}),
    preview: vi.fn(() => Promise.reject(new Error('not looked up'))),
    install: vi.fn(() => Promise.resolve()),
    update: vi.fn(async () => {}),
    installKnown: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    setHidden: vi.fn(async () => {}),
    setAutoUpdate: vi.fn(async () => {}),
    acceptFiles: vi.fn(async () => {}),
    answerFolder: vi.fn(async () => {}),
    listPlugins: vi.fn(() => Promise.reject(new Error('not read here'))),
    enableMaps: vi.fn(async () => {}),
    buildAnswer: vi.fn(async () => {}),
};

/* the PC's own page with nothing paired */
const pairing = pairingApi();

function props(over: Partial<SettingsPageProps> = {}): SettingsPageProps {
    return {
        titleStrip: null,
        connStatus: 'live',
        isGameRunning: true,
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
        tabs: {
            offered: ['map', 'inventory', 'missions', 'reference', 'chat'],
            rules: { hidden: [], aiSetUp: true },
            onToggle: () => undefined,
        },
        chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: () => undefined,
        plugins,
        pairing,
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

/* a plugin the PC lists with an update waiting on the player (SETTINGS-168) */
function pluginWith(id: string, name: string, update: object | null, extra: object = {}) {
    return {
        id,
        name,
        version: '1.0.0',
        untested: false,
        updateNotices: [],
        notices: false,
        author: null,
        games: [],
        installed: {
            url: `https://example.test/${id}`,
            updates: true,
            autoUpdate: false,
            update,
            checkError: null,
            index: null,
            ...extra,
        },
    };
}
const waiting = (version: string, wants: string[] = []) => ({
    version,
    sha256: 'a'.repeat(64),
    wants,
    automatic: false,
    waitingForGame: false,
});
function withPlugins(list: object[]): PluginsApi {
    return {
        ...plugins,
        data: {
            plugins: list,
            job: null,
            hidden: [],
            known: [],
            refused: [],
            installError: null,
            foldersError: null,
            reading: [],
            blocks: { problem: null, games: [], folders: [] },
        } as never,
    };
}
const needs = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll('.settings-need')].map(n => n.textContent ?? '');

/** What leaving Settings does to the page and the address (the shell strips the address). */
function leave(r: { unmount: () => void }) {
    r.unmount();
    window.location.hash = '';
}

function settings(over: Partial<SettingsPageProps> = {}) {
    return render(<SettingsPage {...props(over)} />);
}

/** Settings with the PC letting other devices connect (NETWORK-09): Share then has Add a device. */
async function sharing(over: Partial<SettingsPageProps> = {}) {
    const on: NetworkAccessResponse = {
        lan: true,
        fixed: false,
        link: 'http://chimeraos.local:4310/',
        addressLink: 'http://192.168.1.250:4310/',
        secureLink: 'https://chimeraos.local:4310/',
        authority: null,
        checkProblem: null,
        pcOs: 'other',
        here: true,
        problem: null,
    };
    vi.stubGlobal(
        'fetch',
        vi.fn((url: string) =>
            Promise.resolve(
                url === '/api/network'
                    ? new Response(JSON.stringify(on))
                    : new Response('{}', { status: 404 }),
            ),
        ),
    );
    const r = settings(over);
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    return r;
}

/* the home list's rows: each page's title and the word beside it, if any */
const heads = (r: ReturnType<typeof render>) =>
    [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')].map(a => [
        a.querySelector('.settings-row-title')?.textContent,
        a.querySelector('.settings-state')?.textContent ?? null,
    ]);

/** One row's [title, word] by its title. */
const NO_PLUGINS = { on: true, lastCheckAt: null, lastSuccessAt: null, failure: null };
const headOf = (r: ReturnType<typeof render>, title: string) => heads(r).find(h => h[0] === title);

/** The home list's row for a page, found by the start of its title. */
const row = (r: ReturnType<typeof render>, title: string | RegExp) =>
    [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')].find(a =>
        title instanceof RegExp
            ? title.test(a.textContent ?? '')
            : (a.textContent ?? '').startsWith(title),
    );

/** Opens the page from the home list. */
function open(r: ReturnType<typeof render>, title: string | RegExp) {
    r.click(row(r, title));
}

/** The title of the page shown, or null on the home list. */
const shown = (r: ReturnType<typeof render>) =>
    r.container.querySelector('.settings-page-title')?.textContent ?? null;

describe('SettingsPage', () => {
    beforeEach(() => {
        localStorage.clear();
        window.location.hash = '';
    });
    afterEach(() => vi.unstubAllGlobals());

    /* the PC answers /api/updates with `body`, and every other request with a 404 */
    async function withUpdates(body: UpdatesResponse) {
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                Promise.resolve(
                    url === '/api/updates'
                        ? new Response(JSON.stringify(body))
                        : new Response('{}', { status: 404 }),
                ),
            ),
        );
        const r = settings();
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        return r;
    }

    describe('the home list (SETTINGS-167 to 170)', () => {
        const review = pluginWith('a', 'Example Quest', waiting('1.1.0', ['read the disc']));
        const ready1 = pluginWith('b', 'Other', waiting('2.0.0'));
        const ready2 = pluginWith('c', 'Third', waiting('3.0.0'));
        const auto = pluginWith('d', 'Auto', { ...waiting('9.0.0'), automatic: true });
        const blocked = pluginWith('e', 'Blocked', null, {
            index: {
                version: '5.0.0',
                sha256: 'b'.repeat(64),
                wants: [],
                blocked: 'needs a newer sdk',
            },
        });

        it('SETTINGS-167: a header card says what is playing and the devices connected, with the one lead action', () => {
            const r = settings({ connectedClients: 2 });
            const head = r.container.querySelector('.settings-head');
            expect(head?.textContent).toContain('Playing Doom');
            expect(head?.textContent).toContain('2 devices connected');
            const lead = head?.querySelector<HTMLButtonElement>('.settings-lead');
            expect(lead?.textContent).toBe('Add a phone or tablet');
            expect(lead?.classList.contains('settings-btn-next')).toBe(true);
            r.click(lead ?? undefined);
            expect(shown(r)).toBe('Share with another device');
        });

        it('SETTINGS-167: no game running says so', () => {
            const r = settings({
                plugins: pluginsApi(),
                isGameRunning: false,
                connectedClients: 1,
            });
            expect(r.container.querySelector('.settings-head')?.textContent).toContain(
                'No game running',
            );
            expect(r.container.querySelector('.settings-head')?.textContent).toContain(
                '1 device connected',
            );
        });

        it('SETTINGS-168: Needs you lists a review for an update that wants a permission and one Install for the rest, never one that cannot install or installs itself', () => {
            const r = settings({ plugins: withPlugins([review, ready1, ready2, auto, blocked]) });
            expect(needs(r)).toEqual([
                expect.stringContaining('Review the Example Quest update'),
                expect.stringContaining('Install 2 updates'),
            ]);
            expect(needs(r)[0]).toContain('It wants to read something new');
            expect(needs(r)[1]).toContain('Ready when you are');
        });

        it('SETTINGS-168: with nothing waiting there is no heading, no box and no dot', () => {
            const r = settings({ plugins: withPlugins([auto, blocked]) });
            expect(r.container.querySelector('.settings-needs')).toBeNull();
            expect(r.container.textContent).not.toContain('Needs you');
            expect(r.container.querySelector('.settings-dot')).toBeNull();
            expect(needs(settings())).toEqual([]);
        });

        it('SETTINGS-168: an item is one tap from its fix, and the Plugins row has an amber dot with a word', () => {
            const r = settings({ plugins: withPlugins([ready1]) });
            expect(row(r, 'Plugins')?.querySelector('.settings-dot')?.textContent).toContain(
                'Needs you',
            );
            /* the link opens the Plugins page (its card is drawn from richer data than these fakes) */
            expect(r.container.querySelector('.settings-need-open')?.getAttribute('href')).toBe(
                '#settings/plugins',
            );
        });

        it('SETTINGS-345: the home list dismisses with the word, as the page does, and no picture', () => {
            const r = settings({ plugins: withPlugins([ready1]) });
            const d = r.container.querySelector('.settings-need-dismiss');
            expect(d?.textContent).toBe('Dismiss');
            expect(d?.querySelector('svg')).toBeNull();
            expect(d?.hasAttribute('title')).toBe(false);
        });

        it('SETTINGS-168: dismissing clears the item and the dot, survives a reload, and returns for something new', () => {
            const r = settings({ plugins: withPlugins([ready1]) });
            r.click(r.container.querySelector<HTMLElement>('.settings-need-dismiss') ?? undefined);
            expect(needs(r)).toEqual([]);
            expect(r.container.querySelector('.settings-dot')).toBeNull();
            expect(r.container.textContent).not.toContain('Needs you');
            leave(r);
            expect(needs(settings({ plugins: withPlugins([ready1]) }))).toEqual([]);
            expect(needs(settings({ plugins: withPlugins([ready1, ready2]) }))).toHaveLength(1);
        });

        it('SETTINGS-170: values are the live state, and an unknown one is left out', () => {
            const r = settings({ plugins: withPlugins([review, ready1]), connectedClients: 3 });
            expect(headOf(r, 'Plugins')).toEqual(['Plugins', '2']);
            /* SETTINGS-370: Games says how many games the plugins list */
            expect(headOf(r, 'Supported games')).toEqual(['Supported games', '0']);
            expect(headOf(r, 'Share with another device')).toEqual([
                'Share with another device',
                '3',
            ]);
            const off = settings({ connStatus: 'offline' });
            expect(headOf(off, 'Share with another device')?.[1]).toBeNull();
            expect(headOf(settings(), 'Plugins')?.[1]).toBeNull();
        });

        it('SETTINGS-169: the rows sit in four groups, each with an icon; the Danger zone is marked', () => {
            const r = settings();
            const groups = [...r.container.querySelectorAll('.settings-group')];
            expect(groups.map(g => g.querySelector('.settings-group-title')?.textContent)).toEqual([
                'This device',
                'Your PC',
                'Help',
                'Danger zone',
            ]);
            expect(groups[3]?.classList.contains('is-danger')).toBe(true);
            for (const a of r.container.querySelectorAll('.settings-row'))
                expect(a.querySelector('.settings-row-icon svg')).not.toBeNull();
        });
    });

    describe('the Danger zone', () => {
        const dangerRows = (r: ReturnType<typeof render>) =>
            [...r.container.querySelectorAll('.settings-group.is-danger .settings-row')].map(
                b => [b.tagName, b.textContent, b.getAttribute('aria-haspopup')] as const,
            );

        it('SETTINGS-420: is the last group, its rows are buttons that open a popup and never a page', () => {
            const r = settings();
            const groups = [...r.container.querySelectorAll('.settings-group')];
            expect(groups.at(-1)?.querySelector('.settings-group-title')?.textContent).toBe(
                'Danger zone',
            );
            expect(dangerRows(r)).toEqual([
                ['BUTTON', 'Factory reset', 'dialog'],
                ['BUTTON', 'Uninstall Mabel', 'dialog'],
            ]);
            const before = window.location.hash;
            r.click(r.button('Uninstall Mabel'));
            expect(r.container.querySelector('[role="dialog"]')).not.toBeNull();
            expect(window.location.hash).toBe(before);
            expect(r.container.querySelector('nav[aria-label="Breadcrumbs"]')).toBeNull();
        });

        it('SETTINGS-420: Uninstall is no page: its old address is the list, and About does not carry it', () => {
            window.location.hash = '#settings/uninstall';
            const r = settings();
            expect(shown(r)).toBeNull();
            expect(window.location.hash).toBe('#settings');
            open(r, 'About');
            expect(r.text()).not.toContain('Uninstall Mabel');
        });

        it('SETTINGS-421: Restart Mabel is the first row where the PC offers it, and waits on the page’s own connection', async () => {
            const pc = heldPc();
            const r = settings({ connStatus: 'live' });
            expect(r.text()).not.toMatch(/restart/i);
            await pc.last('GET /api/restart').answer({ offered: true });
            expect(dangerRows(r).map(row => row[1])).toEqual([
                'Restart Mabel',
                'Factory reset',
                'Uninstall Mabel',
            ]);
            r.click(r.button('Restart Mabel'));
            r.click(r.button('Restart'));
            await pc.last('POST /api/restart').answer({ restarting: true });
            r.rerender(<SettingsPage {...props({ connStatus: 'offline' })} />);
            expect(r.container.querySelector('[role="dialog"]')).not.toBeNull();
            r.rerender(<SettingsPage {...props({ connStatus: 'live' })} />);
            expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        });

        it('SETTINGS-422: Factory reset asks once, in the popup, and only its button resets', async () => {
            const reset = vi.fn(() => Promise.resolve(null));
            const r = settings({ pairing: pairingApi({ reset }) });
            r.click(r.button('Factory reset'));
            const text = r.container.querySelector('[role="dialog"]')?.textContent ?? '';
            expect(text).toContain('Every device is removed, the primary one too.');
            expect(text).toContain('Your maps, notes, plugins and permissions.');
            r.click(r.button('Cancel'));
            expect(reset).not.toHaveBeenCalled();
            r.click(r.button('Factory reset'));
            const confirm = [...r.container.querySelectorAll('[role="dialog"] button')].find(
                b => b.textContent === 'Factory reset',
            );
            expect(confirm?.className).toContain('settings-btn-danger');
            r.click(confirm as HTMLElement);
            expect(reset).toHaveBeenCalledOnce();
            await act(async () => {
                await Promise.resolve();
            });
            expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        });

        it('SETTINGS-422, SETTINGS-848: where this device may not reset, the row keeps its place and says who may', () => {
            const reset = vi.fn(() => Promise.resolve(null));
            const r = settings({
                pairing: pairingApi({
                    view: { asker: 'paired', name: 'iPad · Safari', hasMain: true },
                    reset,
                }),
            });
            const danger = r.container.querySelector('.settings-group.is-danger');
            const row = [...(danger?.querySelectorAll('button') ?? [])].find(b =>
                b.textContent?.includes('Factory reset'),
            );
            expect(row).toBe(danger?.querySelector('button'));
            expect(row?.getAttribute('aria-disabled')).toBe('true');
            expect(row?.disabled).toBe(false);
            expect(row?.getAttribute('aria-haspopup')).toBeNull();
            expect(row?.querySelectorAll('svg')).toHaveLength(2);
            const note = danger?.querySelector('[role="status"]');
            /* empty and never hidden: a line a screen reader doesn't know yet is not read out */
            expect(note?.textContent).toBe('');
            expect(note?.hasAttribute('hidden')).toBe(false);
            r.click(row);
            expect(note?.textContent).toBe('Only the primary device or the PC can do this.');
            expect(note?.hasAttribute('hidden')).toBe(false);
            expect(r.container.querySelector('[role="dialog"]')).toBeNull();
            expect(reset).not.toHaveBeenCalled();
        });
    });

    it('SETTINGS-158: an address for Updates when the PC has no updater shows the list, and the address says so', async () => {
        window.location.hash = '#settings/updates';
        const r = await withUpdates({ updater: false, plugins: NO_PLUGINS });
        expect(r.container.querySelector('.settings-row')).not.toBeNull();
        expect(window.location.hash).toBe('#settings');
    });

    it('SETTINGS-158: an address for a page that is not in the list shows the list, and the address says so', async () => {
        window.location.hash = '#settings/nope';
        const r = await withUpdates({ updater: false, plugins: NO_PLUGINS });
        expect(r.container.querySelector('.settings-row')).not.toBeNull();
        expect(window.location.hash).toBe('#settings');
    });

    it('UPDATES-08: an Updates card, before About, only when the PC has an updater', async () => {
        const none = await withUpdates({ updater: false, plugins: NO_PLUGINS });
        expect(heads(none).map(h => h[0])).not.toContain('Updates');
        leave(none);
        const tester = await withUpdates({
            updater: true,
            plugins: NO_PLUGINS,
            installed: '2.4.0',
            on: false,
            lastCheckAt: null,
            status: { kind: 'not-checked' },
            staged: null,
        });
        expect(heads(tester).map(h => h[0])).toEqual([
            'Spoilers',
            'Chat AI',
            'Tabs',
            'Connection',
            'Supported games',
            'Plugins',
            'Permissions',
            'Share with another device',
            'Updates',
            'Help',
            'How to read Mabel',
            'Storage',
            'Report a problem',
            'About',
        ]);
        leave(tester);
        /* a PC that doesn't answer: the card says so, rather than vanish as if there were no updater */
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}', { status: 500 }))),
        );
        const unread = settings();
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(heads(unread).map(h => h[0])).toContain('Updates');
        open(unread, 'Updates');
        expect(unread.text()).toContain("The PC's update status couldn't be read.");
    });

    it('SETTINGS-157: lists its pages in order, each a row, with a mark and a word for a state', () => {
        expect(heads(settings())).toEqual([
            ['Spoilers', 'What’s left'],
            ['Chat AI', null],
            ['Tabs', null],
            ['Connection', '● Connected'],
            ['Supported games', null],
            ['Plugins', null],
            ['Permissions', null],
            ['Share with another device', '1'],
            ['Help', null],
            ['How to read Mabel', null],
            ['Storage', null],
            ['Report a problem', null],
            ['About', CORE_VERSION],
        ]);
        expect(shown(settings())).toBeNull();
    });

    it('SETTINGS-820: the Report a problem row is the other rows’ own (their class, so their 44 px) and has no state word', () => {
        const r = settings();
        const report = row(r, 'Report a problem');
        const storage = row(r, 'Storage');
        expect(report?.className).toBe(storage?.className);
        expect(report?.querySelector('.settings-state')).toBeNull();
    });

    it('SETTINGS-820, SETTINGS-821: Report a problem is under Help with its own address and breadcrumbs, and holds the button', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
        );
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const r = settings();
        open(r, 'Report a problem');
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(window.location.hash).toBe('#settings/report');
        const crumbs = r.container.querySelector('nav[aria-label="Breadcrumbs"]');
        expect([...(crumbs?.querySelectorAll('li') ?? [])].map(li => li.textContent)).toEqual([
            'Settings',
            'Report a problem',
        ]);
        expect(
            [...r.container.querySelectorAll('button')].some(
                b => b.textContent === 'Report a problem',
            ),
        ).toBe(true);
    });

    it('SETTINGS-823: About holds no Report a problem button and asks the PC for no problems', async () => {
        const fetched = vi.fn((_url: string) =>
            Promise.resolve(new Response('{}', { status: 404 })),
        );
        vi.stubGlobal('fetch', fetched);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const r = settings();
        open(r, 'About');
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(shown(r)).toBe('About');
        expect(
            [...r.container.querySelectorAll('button')].some(
                b => b.textContent === 'Report a problem',
            ),
        ).toBe(false);
        expect(
            fetched.mock.calls.map(c => c[0]).filter(u => u.startsWith('/api/problems')),
        ).toEqual([]);
    });

    it('SETTINGS-410: Storage is under Help, has its own address and breadcrumbs, and asks the PC for its sizes', async () => {
        const answer = { totalBytes: 5 * 1024 * 1024, maps: [{ gameId: 'zz', bytes: 1024 }] };
        const fetcher = vi.fn((url: string) =>
            Promise.resolve(
                url === '/api/storage'
                    ? new Response(JSON.stringify(answer))
                    : new Response('{}', { status: 404 }),
            ),
        );
        vi.stubGlobal('fetch', fetcher);
        const r = settings();
        const help = [...r.container.querySelectorAll('.settings-group')].find(
            g => g.querySelector('.settings-group-title')?.textContent === 'Help',
        );
        expect(
            [...(help?.querySelectorAll('.settings-row-title') ?? [])].map(t => t.textContent),
        ).toEqual(['Help', 'How to read Mabel', 'Storage', 'Report a problem', 'About']);
        open(r, 'Storage');
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(window.location.hash).toBe('#settings/storage');
        const crumbs = r.container.querySelector('nav[aria-label="Breadcrumbs"]');
        expect([...(crumbs?.querySelectorAll('li') ?? [])].map(li => li.textContent)).toEqual([
            'Settings',
            'Storage',
        ]);
        expect(r.text()).toContain('Mabel uses 5.0 MB on your PC.');
        expect(fetcher).toHaveBeenCalledWith('/api/storage', expect.anything());
    });

    it('SETTINGS-862: Tabs is under This device after Chat AI, with its own address, title and breadcrumbs', () => {
        const r = settings();
        const device = [...r.container.querySelectorAll('.settings-group')].find(
            g => g.querySelector('.settings-group-title')?.textContent === 'This device',
        );
        expect(
            [...(device?.querySelectorAll('.settings-row-title') ?? [])].map(t => t.textContent),
        ).toEqual(['Spoilers', 'Chat AI', 'Tabs', 'Keep the screen awake']);
        open(r, 'Tabs');
        expect(window.location.hash).toBe('#settings/tabs');
        expect(shown(r)).toBe('Tabs on this device');
        const crumbs = r.container.querySelector('nav[aria-label="Breadcrumbs"]');
        expect([...(crumbs?.querySelectorAll('li') ?? [])].map(li => li.textContent)).toEqual([
            'Settings',
            'Tabs',
        ]);
        expect(r.container.querySelectorAll('[data-tab-row]')).toHaveLength(5);
    });

    it('SETTINGS-867: through Settings, "Set up an AI" opens the Chat AI page', () => {
        const r = settings({
            tabs: {
                offered: ['map', 'chat'],
                rules: { hidden: [], aiSetUp: false },
                onToggle: () => undefined,
            },
        });
        open(r, 'Tabs');
        r.click([...r.container.querySelectorAll('a')].find(a => a.textContent === 'Set up an AI'));
        expect(window.location.hash).toBe('#settings/ai');
    });

    it('SETTINGS-412: through Settings, a game shows its plugin’s title; before the plugin list arrives nothing is claimed about its plugin', async () => {
        const answer = { totalBytes: 10, maps: [{ gameId: 'game-a', bytes: 1024 }] };
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response(JSON.stringify(answer)))),
        );
        const storageRows = async (over: Partial<SettingsPageProps>) => {
            const r = settings(over);
            open(r, 'Storage');
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            const text = r.container.querySelector('.storage-row')?.textContent ?? '';
            leave(r);
            return text;
        };
        expect(await storageRows({ plugins: pluginsApi({ plugins: [pluginView()] }) })).toBe(
            'Doom1.0 KB',
        );
        /* the list not here yet (or failed for good): no "isn't installed" about a plugin that may be */
        const waiting = await storageRows({ plugins });
        expect(waiting).toContain('1.0 KB');
        expect(waiting).not.toContain('installed');
        expect(waiting).not.toContain('game-a');
    });

    it('SETTINGS-157: a page has breadcrumbs, Settings then its title, and no back button', () => {
        const r = settings();
        open(r, 'Plugins');
        expect(shown(r)).toBe('Plugins');
        const crumbs = r.container.querySelector('nav[aria-label="Breadcrumbs"]');
        expect([...(crumbs?.querySelectorAll('li') ?? [])].map(li => li.textContent)).toEqual([
            'Settings',
            'Plugins',
        ]);
        expect(crumbs?.querySelector('li[aria-current="page"]')?.textContent).toBe('Plugins');
        expect(r.container.querySelector('button[aria-label*="ack" i]')).toBeNull();
        expect(r.button(/^Back/i)).toBeUndefined();
        r.click(crumbs?.querySelector('a') ?? undefined);
        expect(shown(r)).toBeNull();
    });

    describe("SETTINGS-313: a plugin's page, in Settings", () => {
        const listed = () => pluginsApi({ plugins: [pluginView()], known: [knownPlugin()] });
        const crumbs = (r: ReturnType<typeof render>) =>
            [...r.container.querySelectorAll('.settings-crumbs li')].map(li => li.textContent);

        it('keeps the address a link opened, with breadcrumbs Settings, Plugins, the name', () => {
            window.location.hash = '#settings/plugins/idtech1';
            const r = settings({ plugins: listed() });
            expect(crumbs(r)).toEqual(['Settings', 'Plugins', 'idTech 1']);
            expect(window.location.hash).toBe('#settings/plugins/idtech1');
            expect(r.text()).toContain('Version');
        });

        it('SETTINGS-323: the front page’s Plugins row, while its game runs, opens the list', () => {
            window.location.hash = '';
            const r = settings({ plugins: listed(), gameId: 'game-a' });
            open(r, 'Plugins');
            expect(window.location.hash).toBe('#settings/plugins');
            expect(crumbs(r)).toEqual(['Settings', 'Plugins']);
            expect(r.container.querySelector('.plugin-page')).toBeNull();
        });

        it('SETTINGS-584: a plugin’s page, and its Credits, are titled once, by its name', () => {
            const headings = (r: ReturnType<typeof render>) =>
                [...r.container.querySelectorAll('h1, h2, h3.plugin-page-title')].map(
                    h => `${h.tagName} ${h.textContent}`,
                );
            window.location.hash = '#settings/plugins/idtech1';
            const page = settings({ plugins: listed() });
            expect(headings(page)).toEqual(['H2 idTech 1']);
            window.location.hash = '#settings/plugins/idtech1/credits';
            const credits = settings({
                plugins: pluginsApi({ plugins: [pluginView({ notices: true })] }),
            });
            expect(headings(credits)).toEqual(['H2 idTech 1']);
            window.location.hash = '#settings/plugins';
            expect(headings(settings({ plugins: listed() }))).toEqual(['H2 Plugins']);
        });

        it('says Credits as a last step, and the Plugins step returns to the list', async () => {
            window.location.hash = '#settings/plugins/idtech1/credits';
            const r = settings({
                plugins: pluginsApi({ plugins: [pluginView({ notices: true })] }),
            });
            expect(crumbs(r)).toEqual(['Settings', 'Plugins', 'idTech 1', 'Credits']);
            const plugins = [
                ...r.container.querySelectorAll<HTMLAnchorElement>('.settings-crumbs a'),
            ][1];
            await act(async () => {
                plugins?.click();
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            expect(window.location.hash).toBe('#settings/plugins');
            expect(crumbs(r)).toEqual(['Settings', 'Plugins']);
            expect(r.text()).toContain('1 installed');
        });

        it('shows the list, with no extra step, for an id the PC does not list', () => {
            window.location.hash = '#settings/plugins/nope';
            const r = settings({ plugins: listed() });
            expect(crumbs(r)).toEqual(['Settings', 'Plugins']);
            expect(r.text()).toContain('1 installed');
        });
    });

    describe('SETTINGS-441, SETTINGS-443, SETTINGS-445: Games pages, through Settings', () => {
        const game = pluginView().games[0];
        if (game === undefined) throw new Error('the fixture has a game');
        const listed = () =>
            pluginsApi({
                plugins: [
                    pluginView({
                        id: 'n64',
                        name: 'Nintendo 64',
                        games: [{ ...game, id: 'mk', title: 'Mario Kart' }],
                    }),
                    pluginView({
                        id: 'bl',
                        name: 'Blasphemous',
                        games: [{ ...game, id: 'bl1', title: 'Blasphemous' }],
                    }),
                ],
            });
        const crumbs = (r: ReturnType<typeof render>) =>
            [...r.container.querySelectorAll('.settings-crumbs li')].map(li => li.textContent);
        const headings = (r: ReturnType<typeof render>) =>
            [...r.container.querySelectorAll('h2, h3.game-title')].map(h => h.textContent);

        it('SETTINGS-443: a game’s page is titled once, by its name, with its system under it', () => {
            window.location.hash = '#settings/games/mk';
            const r = settings({ plugins: listed() });
            expect(crumbs(r)).toEqual(['Settings', 'Supported games', 'Mario Kart']);
            expect(headings(r)).toEqual(['Mario Kart']);
            expect(r.container.querySelector('.game-system')?.textContent).toBe('Nintendo 64');
        });

        it('SETTINGS-445: a game named as its plugin is printed once, with no system line', () => {
            window.location.hash = '#settings/games/bl1';
            const r = settings({ plugins: listed() });
            expect(headings(r)).toEqual(['Blasphemous']);
            expect(r.container.querySelector('.game-system')).toBeNull();
        });

        it('SETTINGS-441: a system’s page is titled by its name, with its own crumb', () => {
            window.location.hash = '#settings/games/system/n64';
            const r = settings({ plugins: listed() });
            expect(crumbs(r)).toEqual(['Settings', 'Supported games', 'Nintendo 64']);
            expect(headings(r)).toEqual(['Nintendo 64']);
            expect(r.text()).toContain('Mario Kart');
            expect(window.location.hash).toBe('#settings/games/system/n64');
        });

        it('SETTINGS-441: a system the PC does not list shows the list', () => {
            window.location.hash = '#settings/games/system/nope';
            const r = settings({ plugins: listed() });
            expect(crumbs(r)).toEqual(['Settings', 'Supported games']);
            expect(headings(r)).toEqual(['Supported games']);
        });
    });

    describe('SETTINGS-485 to 495: the Games pages reviewed, through Settings', () => {
        const base = pluginView().games[0];
        if (base === undefined) throw new Error('the fixture has a game');
        type Game = typeof base;
        const many = (over: Partial<Game> = {}) =>
            pluginsApi({
                plugins: [
                    pluginView({
                        id: 'n64',
                        name: 'Nintendo 64',
                        games: [
                            { ...base, id: 'mk', title: 'Mario Kart', ...over },
                            { ...base, id: 'sf', title: 'Star Fox' },
                            { ...base, id: 'ys', title: 'Yoshi’s Story' },
                        ],
                    }),
                    pluginView({
                        id: 'idtech1',
                        name: 'idTech 1',
                        games: [{ ...base, id: 'doom', title: 'Doom' }],
                    }),
                ],
            });
        /* the browser's Back: the address changes by itself and the page hears it; waits for what Back should show, with room for a loaded machine */
        const back = (shown: () => void) =>
            act(async () => {
                window.history.back();
                await vi.waitFor(shown, { timeout: 20_000 });
            });
        const tick = () => act(async () => void (await new Promise(done => setTimeout(done, 0))));
        const rowOf = (r: ReturnType<typeof render>, name: string) =>
            [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')].find(a =>
                a.textContent?.includes(name),
            );
        const crumbLink = (r: ReturnType<typeof render>, name: string) =>
            [...r.container.querySelectorAll<HTMLAnchorElement>('.settings-crumbs a')].find(
                a => a.textContent === name,
            );
        const scroller = (r: ReturnType<typeof render>) => {
            const el = r.container.querySelector<HTMLElement>('.settings-page');
            if (el === null) throw new Error('no settings page');
            return el;
        };
        const typeIn = (r: ReturnType<typeof render>, value: string) => {
            const input = r.container.querySelector('input');
            if (input === null) throw new Error('no search field');
            act(() => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
                    input,
                    value,
                );
                input.dispatchEvent(new Event('input', { bubbles: true }));
            });
        };
        const mounted = (over: Partial<SettingsPageProps>) => {
            const r = settings(over);
            document.body.append(r.container);
            return r;
        };
        const done = (r: ReturnType<typeof render>) => {
            r.container.remove();
            leave(r);
        };

        it('SETTINGS-485: every step of a breadcrumb line, the middle ones too, can be cut short', () => {
            window.location.hash = '#settings/games/system/n64';
            const r = settings({ plugins: many() });
            const steps = [...r.container.querySelectorAll('.settings-crumbs li')];
            expect(steps).toHaveLength(3);
            for (const li of steps) {
                expect(li.querySelectorAll('.settings-crumb-label')).toHaveLength(1);
            }
            expect(
                r.container.querySelector('.settings-crumbs a .settings-crumb-label'),
            ).not.toBeNull();
            leave(r);
        });

        it('SETTINGS-486: Back from a game returns to what was typed, the scroll and the opened row', async () => {
            window.location.hash = '#settings/games';
            const r = mounted({ plugins: many() });
            typeIn(r, 'nintendo');
            scroller(r).scrollTop = 300;
            r.click(rowOf(r, 'Yoshi'));
            await tick();
            expect(scroller(r).scrollTop).toBe(0);
            expect(r.container.querySelector('input')).toBeNull();
            r.click(crumbLink(r, 'Supported games'));
            await tick();
            expect(r.container.querySelector('input')?.value).toBe('nintendo');
            expect(scroller(r).scrollTop).toBe(300);
            expect(document.activeElement).toBe(rowOf(r, 'Yoshi'));
            done(r);
        });

        it('SETTINGS-487: Back from a system’s game returns to that list, and from the system to Games', async () => {
            window.location.hash = '#settings/games';
            const r = mounted({ plugins: many() });
            scroller(r).scrollTop = 40;
            r.click(rowOf(r, 'Nintendo 64'));
            await tick();
            scroller(r).scrollTop = 250;
            r.click(rowOf(r, 'Star Fox'));
            await tick();
            expect(scroller(r).scrollTop).toBe(0);
            await back(() => {
                expect(scroller(r).scrollTop).toBe(250);
                expect(document.activeElement).toBe(rowOf(r, 'Star Fox'));
            });
            await back(() => {
                expect(scroller(r).scrollTop).toBe(40);
                expect(document.activeElement).toBe(rowOf(r, 'Nintendo 64'));
            });
            done(r);
        });

        it.each([
            [
                'maps are built as you play',
                {},
                'Maps are built as you play',
                'Your PC builds them slowly',
            ],
            [
                'every map is built',
                {
                    maps: {
                        state: 'built',
                        at: '2026-12-01T00:00:00Z',
                        code: { state: 'current' },
                    },
                },
                'Every map is built',
                'Every map is already built.',
            ],
            ['the game is paused', { blocked: true }, 'Maps are paused', null],
            [
                'no files were found',
                { sources: [], lookedFor: [] },
                'No game files were found',
                null,
            ],
        ] as const)(
            'SETTINGS-488: "Now" under a headline of its own: %s',
            (_what, over, headline, now) => {
                window.location.hash = '#settings/games/mk';
                const r = settings({ plugins: many(over as Partial<Game>) });
                expect(r.text()).toContain(headline);
                const nowLines = [...r.container.querySelectorAll('.game-maps-now dd')].map(
                    d => d.textContent,
                );
                expect(now === null ? nowLines : []).toEqual([]);
                expect(nowLines.some(l => now !== null && (l ?? '').includes(now))).toBe(
                    now !== null,
                );
                /* the line that is true of one headline stays under that one */
                expect(r.text().includes('builds them slowly while you play')).toBe(
                    headline === 'Maps are built as you play',
                );
                leave(r);
            },
        );

        it('SETTINGS-489: the Maps button sits in the headline’s row and is outlined', () => {
            window.location.hash = '#settings/games/mk';
            const r = settings({ plugins: many() });
            const head = r.container.querySelector('.game-maps-head');
            expect(head?.querySelector('.game-maps-headline')?.textContent).toBe(
                'Maps are built as you play',
            );
            const build = head?.querySelector('button');
            expect(build?.textContent).toBe('Build');
            expect(build?.className).toContain('settings-btn-plain');
            expect(build?.className).not.toContain('settings-btn-next');
            leave(r);
        });

        it('SETTINGS-491: a system’s page names its games without repeating the system', () => {
            window.location.hash = '#settings/games/system/n64';
            const r = settings({ plugins: many() });
            expect(
                [...r.container.querySelectorAll('a.settings-row')].map(a => a.textContent),
            ).toEqual(['Mario Kart', 'Star Fox', 'Yoshi’s Story']);
            leave(r);
        });

        it('SETTINGS-492: a search lists the game being played once', () => {
            window.location.hash = '#settings/games';
            const r = settings({ plugins: many(), gameId: 'mk', gameTitle: 'Mario Kart' });
            typeIn(r, 'mario');
            const rows = [...r.container.querySelectorAll('a.settings-row')].filter(a =>
                a.textContent?.includes('Mario Kart'),
            );
            expect(rows).toHaveLength(1);
            expect(r.text()).toContain('Playing now');
            leave(r);
        });

        it('SETTINGS-493: a game the PC stops listing takes its history entry; no step is added', async () => {
            window.location.hash = '#settings/games/mk';
            const r = settings({ plugins: many() });
            const before = window.history.length;
            const gone = many();
            const [n64, ...rest] = gone.data?.plugins ?? [];
            if (n64 === undefined || gone.data === null) throw new Error('fixture');
            const next = {
                ...gone,
                data: {
                    ...gone.data,
                    plugins: [{ ...n64, games: n64.games.filter(g => g.id !== 'mk') }, ...rest],
                },
            };
            r.rerender(<SettingsPage {...props({ plugins: next })} />);
            await tick();
            expect(window.location.hash).toBe('#settings/games');
            expect(window.history.length).toBe(before);
            leave(r);
        });

        it('SETTINGS-494: the game being played says Playing on its own page', () => {
            window.location.hash = '#settings/games/mk';
            const playing = settings({ plugins: many(), gameId: 'mk', gameTitle: 'Mario Kart' });
            expect(playing.container.querySelector('.game-system')?.textContent).toContain(
                'Playing',
            );
            leave(playing);
            window.location.hash = '#settings/games/mk';
            const other = settings({ plugins: many(), gameId: 'sf', gameTitle: 'Star Fox' });
            expect(other.container.querySelector('.game-system')?.textContent).toBe('Nintendo 64');
            leave(other);
        });
    });

    it('SETTINGS-300: the home has no breadcrumbs (the page is titled once); a page keeps them', () => {
        const r = settings();
        expect(r.container.querySelector('nav[aria-label="Breadcrumbs"]')).toBeNull();
        open(r, 'About');
        expect(r.container.querySelector('nav[aria-label="Breadcrumbs"]')).not.toBeNull();
    });

    it.each([
        ['the PC itself', pairingApi(), true],
        [
            'a paired device',
            pairingApi({ view: { asker: 'paired', name: 'iPad · Safari', hasMain: true } }),
            true,
        ],
        ['an unpaired device', pairingApi({ view: { asker: 'unpaired', hasMain: true } }), false],
        ["a page the PC hasn't answered yet", pairingApi({ view: undefined }), false],
    ])(
        'SETTINGS-302: Needs you and its dots show only where the page may act: %s: %s',
        (_who, asker, shows) => {
            const list = [pluginWith('a', 'Example Quest', waiting('1.1.0', ['read the disc']))];
            const r = settings({ plugins: withPlugins(list), pairing: asker });
            expect(needs(r).length).toBe(shows ? 1 : 0);
            expect(r.container.querySelectorAll('.settings-dot').length).toBe(shows ? 1 : 0);
            expect(/Needs you/.test(r.text())).toBe(shows);
        },
    );

    it('SETTINGS-158: each page has its own # address, and the address opens it', async () => {
        const r = settings();
        open(r, 'About');
        expect(window.location.hash).toBe('#settings/about');
        r.click(r.container.querySelector<HTMLAnchorElement>('.settings-crumbs a') ?? undefined);
        expect(window.location.hash).toBe('#settings');
        await act(async () => {
            window.location.hash = '#settings/spoilers';
            await new Promise(resolve => setTimeout(resolve, 0));
        });
        expect(shown(r)).toBe('Spoilers');
        expect(settings().container.querySelector('.settings-page-title')?.textContent).toBe(
            'Spoilers',
        );
    });

    it.each(['#settings/nope', '#settings/<img src=x onerror=alert(1)>', '#settings/../x'])(
        'SETTINGS-158: %s opens the home list and draws nothing from the address',
        hash => {
            window.location.hash = hash;
            const r = settings();
            expect(shown(r)).toBeNull();
            expect(r.container.querySelector('img')).toBeNull();
            expect(heads(r)).toHaveLength(13);
        },
    );

    it('SETTINGS-158: the page does not take the address off when it goes: the shell does, on leaving Settings', () => {
        const r = settings();
        open(r, 'About');
        r.unmount();
        expect(window.location.hash).toBe('#settings/about');
        /* the shell's part, so the next open is the home list (hooks/settings-address.test.tsx) */
        window.location.hash = '';
        expect(shown(settings())).toBeNull();
    });

    it('SETTINGS-159: a step back returns to the same place in the list: scrolled, with the row focused', () => {
        const r = settings();
        document.body.append(r.container);
        const page = r.container.querySelector<HTMLElement>('.settings-page');
        if (page === null) throw new Error('no settings page');
        page.scrollTop = 120;
        open(r, 'Spoilers');
        expect(page.scrollTop).toBe(0);
        r.click(r.container.querySelector<HTMLAnchorElement>('.settings-crumbs a') ?? undefined);
        expect(page.scrollTop).toBe(120);
        expect(document.activeElement?.getAttribute('data-page')).toBe('spoilers');
        r.container.remove();
    });

    it('SETTINGS-164: no page, and not the list, carries a tooltip: a phone cannot hover', () => {
        const tooltips: string[] = [];
        for (const place of [null, ...SETTINGS_PAGES]) {
            window.location.hash = hashOfPlace(place);
            const r = settings();
            /* a page the PC left out (Updates, without an updater) is simply not there */
            for (const el of r.container.querySelectorAll('[title]'))
                tooltips.push(`${place ?? 'list'}: ${el.tagName} ${el.getAttribute('title')}`);
            leave(r);
        }
        expect(tooltips).toEqual([]);
    });

    it('SETTINGS-165: the state beside a row is a mark and a word, never colour alone', () => {
        const r = settings({ connStatus: 'offline' });
        expect(headOf(r, 'Connection')).toEqual(['Connection', '● Offline']);
        expect(r.container.querySelector('.settings-state [aria-hidden="true"]')?.textContent).toBe(
            '● ',
        );
    });

    it('MAP-29, MAP-30: explains the map’s veil, dashed edge and gold edge, by the map’s own classes', () => {
        const r = settings();
        open(r, 'How to read Mabel');
        const marks = [...r.container.querySelectorAll('#settings-reading .reading-key-mark')];
        expect(
            marks.slice(11, 14).map(m => m.querySelector('rect')?.getAttribute('class')),
        ).toEqual(['map-cell-left', 'map-cell-unread', 'map-cell-picked']);
    });

    it('MAP-19: explains the map’s fog over places not explored, by the map’s own class', () => {
        const r = settings();
        open(r, 'How to read Mabel');
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        expect(rows[14]?.querySelector('.reading-key-mark g.map-unexplored rect')).not.toBeNull();
        expect(rows[14]?.textContent).toBe(
            'A grey shadow on the map: a place you haven’t been to yet.',
        );
    });

    it('COOP-05: explains a co-op partner by the Map’s own partner mark', () => {
        const r = settings();
        open(r, 'How to read Mabel');
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        expect(rows[15]?.querySelector('.reading-key-mark svg.partner-mark')).not.toBeNull();
        expect(rows[15]?.textContent).toBe(
            'A coloured arrow, Player 2 and up: another player in co-op.',
        );
    });

    it('MAP-50: says lighter ground is higher, beside a light and a dark swatch, not as the veil', () => {
        const r = settings();
        open(r, 'How to read Mabel');
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        const fills = [...(rows[16]?.querySelectorAll('.reading-key-mark rect') ?? [])].map(x =>
            x.getAttribute('fill'),
        );
        expect(fills).toHaveLength(2);
        expect(rows[16]?.textContent).toMatch(/^Lighter ground on the map is higher than you/);
        expect(rows[16]?.querySelector('.map-cell-left')).toBeNull();
    });

    it('SETTINGS-63: explains each mark beside the mark itself, drawn by the screens’ own code', () => {
        const r = settings();
        expect(r.container.querySelector('#settings-reading')).toBeNull();
        open(r, 'How to read Mabel');
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        const mark = (i: number) => rows[i]?.querySelector('.reading-key-mark') ?? null;
        const said = rows.map(li => {
            const m = li.querySelector('.reading-key-mark');
            return m ? spokenText(m) : '';
        });
        /* Missions' count is two lines: its parts are checked below */
        expect(said).toHaveLength(17);
        /* SPOILERS-08: the "?" a level keeps a thing back with, said by its name */
        expect(said[10]).toBe('[Not seen yet]');
        expect(said.slice(0, 9)).toEqual([
            '[Done]',
            '[To do]',
            '[Not tracked]',
            '',
            '',
            '',
            '',
            '?',
            '10/19 · 2 [Not tracked]',
        ]);
        /* the tick, the ring and the unknown mark are the screens' own */
        expect(mark(0)?.querySelector('.guide-mark.is-done')).not.toBeNull();
        expect(mark(1)?.querySelector('.guide-mark.is-not_done')).not.toBeNull();
        expect(
            mark(2)?.querySelector('.unknown-mark.is-mark[aria-label="Not tracked"]'),
        ).not.toBeNull();
        /* the checklist's picture in each state, and its frame with no picture */
        expect([3, 4, 5, 7].map(i => mark(i)?.firstElementChild?.className)).toEqual([
            'collect-pic ',
            'collect-pic is-missing',
            'collect-pic is-untracked',
            'collect-pic collect-pic-none is-untracked',
        ]);
        /* the "?" stands for the picture, which is unnamed too: the line beside it says it */
        expect(mark(7)?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
        /* a neutral picture, no game's: drawn here, not fetched from a plugin's assets */
        expect(mark(3)?.querySelector('img')?.getAttribute('src')).toMatch(
            /^data:image\/svg\+xml,/,
        );
        /* both counts the screens draw: a slot grid's on one line, Missions' over its mark */
        expect(mark(8)?.querySelector('.kicker-count')).not.toBeNull();
        expect(mark(9)?.querySelector('.has-untracked > .count-figure')?.textContent).toBe('4/6');
        expect(
            mark(9)?.querySelector('.has-untracked > .is-untracked > .unknown-mark'),
        ).not.toBeNull();
        /* one short line each */
        for (const li of rows) expect(li.textContent?.length).toBeLessThan(70);
        /* no mark is a button: the card is the one place they're explained */
        expect(r.container.querySelector('#settings-reading button')).toBeNull();
    });

    it('SETTINGS-63: the empty slot, and count lines that say what the totals leave out', () => {
        const r = settings();
        open(r, 'How to read Mabel');
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        /* design rule 9: the empty slot level 1 draws (SPOILERS-08), as a slot grid's, and the "?"
         * level 2 draws, with how to reveal it */
        expect(rows[6]?.querySelector('.reading-key-mark')?.firstElementChild?.className).toBe(
            'mm-mask-slot is-blank reading-key-slot',
        );
        expect(rows[10]?.querySelector('.mm-mask-slot.is-unseen .unseen-mark')).not.toBeNull();
        expect(rows[10]?.textContent).toContain('Reveal');
        /* every count (slot grids, checklists, Missions) leaves the unread out of its total, and
         * the key says so: "2 more", not 2 of the 19 (ITEMS-21, ITEMS-25, MISSIONS-17) */
        expect(rows.slice(8, 10).map(li => li.lastElementChild?.textContent)).toEqual([
            '10 of 19 done, held or collected, and 2 more not tracked.',
            'In Missions: 4 of 6 done, and under it 2 more not tracked.',
        ]);
    });
    it('SETTINGS-157: says on the Connection row that the PC is not connected, as a mark and a word', () => {
        expect(headOf(settings({ connStatus: 'offline' }), 'Connection')).toEqual([
            'Connection',
            '● Offline',
        ]);
        expect(headOf(settings({ isGameRunning: false }), 'Connection')).toEqual([
            'Connection',
            '● Connected',
        ]);
    });

    it('PAIRING-23: asks for no token, and the PC with the network off speaks of no pairing, offline or connected', () => {
        for (const connStatus of ['offline', 'live'] as const) {
            for (const head of ['Connection', 'Plugins', 'Share']) {
                const r = settings({ connStatus });
                open(r, head);
                expect(r.container.querySelector('input[type="password"]')).toBeNull();
                expect(r.container.textContent).not.toMatch(/token|paired|pair this/i);
                leave(r);
            }
        }
    });

    it('SETTINGS-36: marks the Chat AI row, in words, while a set-up AI has no usage limit', () => {
        const keyed = { ...settingsForKind('anthropic', 'pc.local'), apiKey: 'sk-ant-api03-k' };
        expect(headOf(settings({ llmSettings: keyed }), 'Chat AI')).toEqual([
            'Chat AI',
            '● Limit needed',
        ]);
        const limited = settings({ llmSettings: { ...keyed, tokensPerDay: 1000 } });
        expect(headOf(limited, 'Chat AI')).toEqual(['Chat AI', null]);
        expect(limited.container.textContent).not.toContain('Limit needed');
    });

    it("REPORTS-25, SETTINGS-822: a stopped line's Details opens Report a problem, again on a second tap, and isn't kept as the player's choice", () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
        );
        expect(shown(settings())).toBeNull();
        const r = settings({ problemFocus: { problemId: 3, seq: 1 } });
        expect(shown(r)).toBe('Report a problem');
        r.click(r.container.querySelector<HTMLAnchorElement>('.settings-crumbs a') ?? undefined);
        expect(shown(r)).toBeNull();
        r.rerender(<SettingsPage {...props()} problemFocus={{ problemId: 3, seq: 2 }} />);
        expect(shown(r)).toBe('Report a problem');
    });

    it("SETTINGS-115: a pause's link opens Plugins, each tap, and isn't kept as the player's choice", () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
        );
        expect(shown(settings())).toBeNull();
        const r = settings({ pluginFocus: { pluginId: 'soh', seq: 1 } });
        expect(shown(r)).toBe('Plugins');
        r.click(r.container.querySelector<HTMLAnchorElement>('.settings-crumbs a') ?? undefined);
        expect(shown(r)).toBeNull();
        r.rerender(<SettingsPage {...props()} pluginFocus={{ pluginId: 'soh', seq: 2 }} />);
        expect(shown(r)).toBe('Plugins');
    });

    describe("SETTINGS-324: a pause's link opens that plugin's page, from anywhere", () => {
        const gc = pluginView({ id: 'gc', name: 'GameCube', installed: null, author: null });
        const listed = () => pluginsApi({ plugins: [pluginView(), gc] });
        const crumbs = (r: ReturnType<typeof render>) =>
            [...r.container.querySelectorAll('.settings-crumbs li')].map(li => li.textContent);
        /* the address says where it is a tick later, as a browser does */
        const settle = () =>
            act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
        const tap = async (r: ReturnType<typeof render>, seq: number, plugins = listed()) => {
            r.rerender(
                <SettingsPage {...props({ plugins })} pluginFocus={{ pluginId: 'idtech1', seq }} />,
            );
            await settle();
        };
        beforeEach(() =>
            vi.stubGlobal(
                'fetch',
                vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
            ),
        );

        it('opens it when Settings opens at the link', async () => {
            const r = settings({
                plugins: listed(),
                pluginFocus: { pluginId: 'idtech1', seq: 1 },
            });
            await settle();
            expect(window.location.hash).toBe('#settings/plugins/idtech1');
            expect(crumbs(r)).toEqual(['Settings', 'Plugins', 'idTech 1']);
        });

        it('opens it from the Settings list, from another page, and from another plugin', async () => {
            const home = settings({ plugins: listed() });
            await tap(home, 1);
            expect(crumbs(home)).toEqual(['Settings', 'Plugins', 'idTech 1']);
            home.unmount();
            window.location.hash = '#settings/about';
            const about = settings({ plugins: listed() });
            await tap(about, 1);
            expect(crumbs(about)).toEqual(['Settings', 'Plugins', 'idTech 1']);
            about.unmount();
            window.location.hash = '#settings/plugins/gc';
            const other = settings({ plugins: listed() });
            await settle();
            expect(crumbs(other)).toEqual(['Settings', 'Plugins', 'GameCube']);
            await tap(other, 1);
            expect(window.location.hash).toBe('#settings/plugins/idtech1');
            expect(crumbs(other)).toEqual(['Settings', 'Plugins', 'idTech 1']);
        });

        it('opens it from the credits and from the Plugins list', async () => {
            window.location.hash = '#settings/plugins/gc/credits';
            const credits = settings({ plugins: listed() });
            await tap(credits, 1);
            expect(crumbs(credits)).toEqual(['Settings', 'Plugins', 'idTech 1']);
            credits.unmount();
            window.location.hash = '#settings/plugins';
            const list = settings({ plugins: listed() });
            await tap(list, 1);
            expect(crumbs(list)).toEqual(['Settings', 'Plugins', 'idTech 1']);
        });

        it('opens it once the list has loaded, and again on a second tap', async () => {
            const r = settings({
                plugins: pluginsApi({}, { data: null }),
                pluginFocus: { pluginId: 'idtech1', seq: 1 },
            });
            await settle();
            expect(crumbs(r)).toEqual(['Settings', 'Plugins']);
            await tap(r, 1);
            expect(crumbs(r)).toEqual(['Settings', 'Plugins', 'idTech 1']);
            r.click(r.container.querySelectorAll<HTMLAnchorElement>('.settings-crumbs a')[1]);
            await settle();
            expect(crumbs(r)).toEqual(['Settings', 'Plugins']);
            await tap(r, 2);
            expect(crumbs(r)).toEqual(['Settings', 'Plugins', 'idTech 1']);
        });
    });

    it('SETTINGS-158, SETTINGS-582, PAIRING-141: Add a device is a step under Share, with its own address, heading and breadcrumbs, and the crumb before it goes back', async () => {
        const code = {
            id: 'c1',
            link: 'https://chimeraos.local:4310/#pair=x',
            shortCode: '1234 5678',
            landingLink: 'http://chimeraos.local:4310/',
            expiresInS: 900,
        };
        const closeCode = vi.fn();
        const r = await sharing({ pairing: pairingApi({ closeCode }) });
        open(r, 'Share');
        /* the PC's answer to Add a device */
        r.rerender(<SettingsPage {...props({ pairing: pairingApi({ code, closeCode }) })} />);
        expect(window.location.hash).toBe('#settings/share/add');
        const crumbs = () => [...r.container.querySelectorAll('.settings-crumbs li')];
        expect(crumbs().map(c => c.textContent)).toEqual([
            'Settings',
            'Share with another device',
            'Add a device',
        ]);
        /* on a phone Share's name is the one cut, never the step's */
        expect(crumbs().map(c => c.classList.contains('long'))).toEqual([false, true, false]);
        expect(r.container.querySelector('.settings-card h2')?.textContent).toBe('Add a device');
        r.click(crumbs()[1]?.querySelector('a') ?? undefined);
        /* the browser says the address changed a moment later */
        await act(async () => new Promise(resolve => setTimeout(resolve, 0)));
        expect(window.location.hash).toBe('#settings/share');
        expect(crumbs()).toHaveLength(2);
        expect(closeCode).toHaveBeenCalled();
    });

    it('SETTINGS-901: a reload at the set-up question opens Help there, and Back to Help has all closed', async () => {
        window.location.hash = '#settings/help';
        window.location.hash = '#settings/help/set-up';
        const r = await sharing();
        const open = () => r.container.querySelector('[aria-expanded="true"]')?.textContent;
        expect(window.location.hash).toBe('#settings/help/set-up');
        expect(open()).toBe('How do I set up Mabel with my game?');
        expect(
            [...r.container.querySelectorAll('.settings-crumbs li')].map(c => c.textContent),
        ).toEqual(['Settings', 'Help']);
        act(() => window.history.back());
        await vi.waitFor(() => expect(window.location.hash).toBe('#settings/help'));
        await vi.waitFor(() => expect(open()).toBeUndefined());
        expect(r.container.querySelectorAll('.unpaired-question')).toHaveLength(10);
    });

    it('SETTINGS-158, SETTINGS-846: Help is a page of its own, all closed, and a step under Share that a reload opens at its question', async () => {
        const r = await sharing();
        open(r, 'Help');
        expect(window.location.hash).toBe('#settings/help');
        expect(r.container.querySelectorAll('.unpaired-question')).toHaveLength(10);
        expect(r.container.querySelector('.unpaired-answer')).toBeNull();
        r.unmount();
        window.location.hash = '#settings/share/help';
        const again = await sharing();
        expect(window.location.hash).toBe('#settings/share/help');
        expect(
            [...again.container.querySelectorAll('.settings-crumbs li')].map(c => c.textContent),
        ).toEqual(['Settings', 'Share with another device', 'Help']);
        expect(again.container.querySelector('[aria-expanded="true"]')?.textContent).toBe(
            'Is it safe on public Wi-Fi?',
        );
    });

    const awakeRow = (r: ReturnType<typeof render>) => r.button(/Keep the screen awake/);
    /* refused for longer than the browser is given to answer (SETTINGS-363) */
    const refusedSettings = () => {
        vi.useFakeTimers();
        try {
            const r = settings({ stayAwakeOn: true, stayAwakeHeld: false });
            act(() => void vi.advanceTimersByTime(1100));
            return r;
        } finally {
            vi.useRealTimers();
        }
    };

    it('SETTINGS-07, SETTINGS-553: Keep the screen awake is a switch on the front page itself, and turns it', () => {
        const onToggleStayAwake = vi.fn();
        const r = settings({ onToggleStayAwake });
        expect(awakeRow(r)).toBeDefined();
        r.click(awakeRow(r));
        expect(onToggleStayAwake).toHaveBeenCalledOnce();
    });

    it('SETTINGS-553: it is the last row under This device, after Chat AI, with its icon, and there is no This screen row', () => {
        const r = settings();
        const group = [...r.container.querySelectorAll('.settings-group')].find(
            g => g.querySelector('.settings-group-title')?.textContent === 'This device',
        );
        const rows = [...(group?.querySelectorAll('.settings-list > li') ?? [])];
        expect(
            rows.map(li => li.querySelector('.settings-row-title, .opt-row-label')?.textContent),
        ).toEqual(['Spoilers', 'Chat AI', 'Tabs', 'Keep the screen awake']);
        expect(rows.at(-1)?.querySelector('.settings-row-icon svg')).not.toBeNull();
        expect(heads(r).map(h => h[0])).not.toContain('This screen');
    });

    it('SETTINGS-553: the row has the same class structure as the rows above it: the row, an icon cell, a title, then its end', () => {
        const r = settings();
        const sibling = r.container.querySelector('.settings-group a.settings-row[data-page="ai"]');
        const mine = awakeRow(r);
        /* the same row class, so the same padding, height and gap */
        expect(mine?.classList.contains('settings-row')).toBe(true);
        expect(sibling?.classList.contains('settings-row')).toBe(true);
        /* the icon in its own cell, first, as a sibling's is */
        expect(mine?.firstElementChild?.className).toBe('settings-row-icon');
        expect(sibling?.firstElementChild?.className).toBe('settings-row-icon');
        /* the words are the row's title, as a sibling's are, so the same size and weight */
        expect(mine?.querySelector('.settings-row-title')?.textContent).toBe(
            'Keep the screen awake',
        );
        expect(sibling?.querySelector('.settings-row-title')).not.toBeNull();
        /* the switch last, where a sibling has its chevron */
        expect(mine?.lastElementChild?.classList.contains('switch')).toBe(true);
    });

    it('SETTINGS-557: the row’s icon is the mock-up’s sun: a disc with eight rays', () => {
        const svg = awakeRow(settings())?.querySelector('.settings-row-icon svg');
        expect(svg?.querySelectorAll('circle')).toHaveLength(1);
        const rays = svg?.querySelector('path')?.getAttribute('d')?.match(/M/g) ?? [];
        expect(rays).toHaveLength(8);
    });

    it('SETTINGS-558: the refusal is under the label, in the row’s own box, with the row’s inset', () => {
        const r = refusedSettings();
        const item = awakeRow(r)?.closest('li');
        const note = item?.querySelector('.settings-row-note');
        expect(note?.textContent).toContain("The browser isn't letting this screen stay awake.");
        /* after the row inside the same item, so under it and in its box */
        expect(note?.previousElementSibling).toBe(awakeRow(r));
        /* the switch's name stays its label alone */
        expect(awakeRow(r)?.textContent).not.toContain("isn't letting");
    });

    it('SETTINGS-559: #settings/screen typed while Settings is open shows the front page and corrects the address', async () => {
        const r = settings();
        await act(async () => {
            window.location.hash = '#settings/screen';
            await new Promise(done => setTimeout(done, 0));
        });
        expect(shown(r)).toBeNull();
        expect(window.location.hash).toBe('#settings');
        expect(awakeRow(r)).toBeDefined();
    });

    it('SETTINGS-554: the page This screen is gone: its old address opens the front page', async () => {
        window.location.hash = '#settings/screen';
        const r = settings();
        await act(async () => {
            await new Promise(done => setTimeout(done, 0));
        });
        expect(shown(r)).toBeNull();
        expect(window.location.hash).toBe('#settings');
        expect(awakeRow(r)).toBeDefined();
    });

    it('SETTINGS-505, SETTINGS-506, SETTINGS-555: the front page row is announced as a switch, named by its label, with its state', () => {
        const off = settings({ stayAwakeOn: false });
        const row = awakeRow(off);
        expect(row?.getAttribute('role')).toBe('switch');
        expect(row?.getAttribute('aria-checked')).toBe('false');
        expect(row?.querySelector('.switch')?.getAttribute('aria-hidden')).toBe('true');
        expect(row?.textContent).toContain('Keep the screen awake');
        const on = settings({ stayAwakeOn: true, stayAwakeHeld: true });
        expect(awakeRow(on)?.getAttribute('aria-checked')).toBe('true');
        expect(awakeRow(on)?.querySelector('.switch.on')).not.toBeNull();
    });

    it('SETTINGS-507: a switch row stays a focusable button, so Space and Enter turn it', () => {
        const onToggleStayAwake = vi.fn();
        const r = settings({ onToggleStayAwake });
        const row = awakeRow(r);
        /* a button's own keys: the browser sends a click for Space and Enter on a focused one */
        expect(row?.tagName).toBe('BUTTON');
        expect(row?.getAttribute('type')).toBe('button');
        expect(row?.tabIndex).toBe(0);
        expect(row?.disabled).toBe(false);
        r.click(row);
        expect(onToggleStayAwake).toHaveBeenCalledOnce();
    });

    it('SETTINGS-363: turned on, nothing is said until the browser has had a second to answer', () => {
        vi.useFakeTimers();
        try {
            const props = { stayAwakeOn: true, stayAwakeHeld: false };
            const answered = settings(props);
            act(() => void vi.advanceTimersByTime(900));
            expect(answered.container.textContent).not.toContain("isn't letting");
            act(() => void vi.advanceTimersByTime(200));
            expect(answered.container.textContent).toContain("isn't letting");
        } finally {
            vi.useRealTimers();
        }
    });

    it('SETTINGS-363, SETTINGS-361, SETTINGS-556: where nothing is held the row says so, on the front page; held, it does not', () => {
        const r = refusedSettings();
        expect(r.container.textContent).toContain(
            "The browser isn't letting this screen stay awake.",
        );
        expect(heads(r).map(h => h[1])).not.toContain('● Awake');
        const held = settings({ stayAwakeOn: true, stayAwakeHeld: true });
        expect(held.container.textContent).not.toContain("isn't letting");
        const off = settings({ stayAwakeOn: false, stayAwakeHeld: false });
        expect(off.container.textContent).not.toContain("isn't letting");
    });

    it.each([
        ['the PC itself', pairingApi(), true],
        [
            'a paired device',
            pairingApi({ view: { asker: 'paired', name: 'iPad · Safari', hasMain: true } }),
            false,
        ],
        ['an unpaired device', pairingApi({ view: { asker: 'unpaired', hasMain: true } }), false],
        ["a page the PC hasn't answered yet", pairingApi({ view: undefined }), false],
    ])(
        "REPORTS-26, SETTINGS-821: Report a problem on %s asks for a plugin's own words only if it is the PC",
        async (_who, asker, asks) => {
            const fetched = vi.fn((_url: string) =>
                Promise.resolve(new Response('{}', { status: 404 })),
            );
            vi.stubGlobal('fetch', fetched);
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            const r = settings({ pairing: asker });
            open(r, 'Report a problem');
            await act(async () => {
                await new Promise(resolve => setTimeout(resolve, 0));
            });
            const urls = fetched.mock.calls.map(c => c[0]);
            expect(urls).toContain('/api/problems');
            expect(urls.includes('/api/problems/messages')).toBe(asks);
        },
    );

    it.each([
        ['the PC itself', pairingApi(), true],
        [
            'a paired device',
            pairingApi({ view: { asker: 'paired', name: 'iPad · Safari', hasMain: true } }),
            true,
        ],
        ['an unpaired device', pairingApi({ view: { asker: 'unpaired', hasMain: true } }), false],
    ])(
        'SETTINGS-119: Plugins lists what was answered, with Forget, on %s: %s',
        async (_who, asker, lists) => {
            const fetched = vi.fn((url: string) =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            problem: null,
                            /* the permissions' own list, which Plugins reads for what is blocked */
                            games: url === '/api/permissions' ? [] : undefined,
                            answers: [
                                {
                                    plugin: { id: 'a', name: 'Plugin A' },
                                    game: { id: 'g', name: 'Majora' },
                                    answer: 'allow',
                                    offered: true,
                                },
                            ],
                        }),
                    ),
                ),
            );
            vi.stubGlobal('fetch', fetched);
            const r = settings({ pairing: asker });
            open(r, 'Plugins');
            await act(async () => {});
            expect(r.text().includes('MajoraPlugin A · Allowed to read')).toBe(lists);
            expect(r.text().includes('Forget answer')).toBe(lists);
            expect(fetched.mock.calls.some(c => c[0] === '/api/plugins/answers')).toBe(lists);
        },
    );
});

describe('Settings → Permissions, through the page (SETTINGS-390, 392, 394, 397)', () => {
    beforeEach(() => {
        /* a touch: no key from an earlier test is this one's (keyedInput.ts) */
        window.dispatchEvent(new Event('pointerdown'));
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        window.location.hash = '';
    });
    const game = (status: 'allowed' | 'blocked', readOn: boolean) => ({
        gameId: 'oot',
        title: 'Ocarina of Time',
        plugin: { id: 'soh', name: 'Ship of Harkinian' },
        status,
        problem: null,
        filesAgain: false,
        switches: {
            read: { on: readOn, usable: true },
            live: { on: true, usable: true },
            folders: [],
        },
    });
    /* the PC: the first list until a change is posted, then the list it answers with */
    const stub = (answer: () => object) => {
        const pc = { changed: false };
        const first = () => ({ problem: null, games: [game('allowed', true)] });
        const fetched = vi.fn((url: string, init?: RequestInit) => {
            if (!url.startsWith('/api/permissions'))
                return Promise.resolve(new Response('{}', { status: 404 }));
            if (init?.method === 'POST') pc.changed = true;
            return Promise.resolve(new Response(JSON.stringify(pc.changed ? answer() : first())));
        });
        vi.stubGlobal('fetch', fetched);
        return fetched;
    };
    const settle = () =>
        act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });

    it('opens from the home, goes into a game with its crumb, and a press shows the PC’s answer, not the first list', async () => {
        const fetched = stub(() => ({ problem: null, games: [game('blocked', false)] }));
        window.location.hash = '';
        const r = settings();
        r.click(row(r, 'Permissions'));
        await settle();
        const list = [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')];
        const go = list.find(a => a.textContent?.includes('Ocarina of Time'));
        expect(go?.textContent).toContain('● Allowed');
        r.click(go);
        await settle();
        expect(window.location.hash).toBe('#settings/permissions/oot');
        const crumbs = [...r.container.querySelectorAll('.settings-crumbs li')].map(
            c => c.textContent,
        );
        expect(crumbs).toEqual(['Settings', 'Permissions', 'Ocarina of Time']);
        const read = [
            ...r.container.querySelectorAll<HTMLButtonElement>('button[role="switch"]'),
        ].find(b => b.textContent?.includes('Let Mabel read this game'));
        expect(read?.getAttribute('aria-checked')).toBe('true');
        r.click(read);
        await settle();
        const post = fetched.mock.calls.find(([, init]) => init?.method === 'POST');
        expect(post?.[0]).toBe('/api/permissions/read');
        expect(post?.[1]?.body).toBe(JSON.stringify({ gameId: 'oot', on: false }));
        expect(r.text()).toContain('● Blocked');
        expect(read?.getAttribute('aria-checked')).toBe('false');
    });

    it('SETTINGS-460: a game’s page through the page is titled once', async () => {
        stub(() => ({ problem: null, games: [game('allowed', true)] }));
        window.location.hash = '#settings/permissions/oot';
        const r = settings();
        await settle();
        const titles = [...r.container.querySelectorAll('h2, h3')].map(h => h.textContent);
        expect(titles.filter(t => t === 'Permissions' || t === 'Ocarina of Time')).toEqual([
            'Ocarina of Time',
        ]);
    });

    it('SETTINGS-463: the list through the page puts a blocked game before an allowed one', async () => {
        const blocked = { ...game('blocked', false), gameId: 'b', title: 'B Blocked' };
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({ problem: null, games: [game('allowed', true), blocked] }),
                    ),
                ),
            ),
        );
        window.location.hash = '#settings/permissions';
        const r = settings();
        await settle();
        const titles = [...r.container.querySelectorAll('a.settings-row .settings-row-title')].map(
            t => t.textContent,
        );
        expect(titles).toEqual(['B Blocked', 'Ocarina of Time']);
    });

    it('SETTINGS-501: Back from a game returns to the same place in the Permissions list: scrolled, with the opened game’s row focused', async () => {
        const second = { ...game('allowed', true), gameId: 'mm', title: 'Majora’s Mask' };
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({ problem: null, games: [game('allowed', true), second] }),
                    ),
                ),
            ),
        );
        window.location.hash = '#settings/permissions';
        const r = settings();
        document.body.append(r.container);
        await settle();
        const page = r.container.querySelector<HTMLElement>('.settings-page');
        if (page === null) throw new Error('no settings page');
        page.scrollTop = 90;
        r.click(
            [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')].find(a =>
                a.textContent?.includes('Majora'),
            ),
        );
        await settle();
        expect(window.location.hash).toBe('#settings/permissions/mm');
        expect(page.scrollTop).toBe(0);
        r.click(
            [...r.container.querySelectorAll<HTMLAnchorElement>('.settings-crumbs a')].find(
                a => a.textContent === 'Permissions',
            ),
        );
        await settle();
        expect(window.location.hash).toBe('#settings/permissions');
        expect(page.scrollTop).toBe(90);
        expect(document.activeElement?.getAttribute('data-game')).toBe('mm');
        r.container.remove();
    });

    it('SETTINGS-501: a game opened by its address, with no list before it, takes no focus when the list returns', async () => {
        stub(() => ({ problem: null, games: [game('allowed', true)] }));
        window.location.hash = '#settings/permissions/oot';
        const r = settings();
        document.body.append(r.container);
        await settle();
        r.click(
            [...r.container.querySelectorAll<HTMLAnchorElement>('.settings-crumbs a')].find(
                a => a.textContent === 'Permissions',
            ),
        );
        await settle();
        expect(document.activeElement?.getAttribute('data-game')).toBeNull();
        r.container.remove();
    });

    it('SETTINGS-397: a screen that is not paired is told how to add the device and the PC is never asked', async () => {
        const fetched = stub(() => ({ problem: null, games: [] }));
        const unpaired = pairingApi({
            view: { asker: 'unpaired', hasMain: true },
        });
        window.location.hash = '#settings/permissions';
        const r = settings({ pairing: unpaired });
        await settle();
        expect(r.text()).toContain('Add this device from Mabel on the PC');
        expect(fetched.mock.calls.some(c => String(c[0]).startsWith('/api/permissions'))).toBe(
            false,
        );
    });

    it('SETTINGS-480, SETTINGS-481: a game’s page in Games shows its state from the PC’s list, read for a paired screen, and links to its permissions', async () => {
        window.location.hash = '#settings/games/oot';
        const fetched = stub(() => ({ problem: null, games: [] }));
        const base = pluginView().games[0];
        if (!base) throw new Error('the fixture has a game');
        const soh = pluginView({
            id: 'soh',
            name: 'Ship of Harkinian',
            games: [{ ...base, id: 'oot', title: 'Ocarina of Time' }],
        });
        const r = settings({ plugins: pluginsApi({ plugins: [soh] }) });
        await settle();
        const row = [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')].find(a =>
            a.textContent?.includes('Permissions'),
        );
        expect(row?.textContent).toContain('● Allowed');
        expect(row?.getAttribute('href')).toBe('#settings/permissions/oot');
        expect(fetched.mock.calls.some(c => c[0] === '/api/permissions')).toBe(true);
    });

    it('SETTINGS-481: an unpaired screen has no such row and asks the PC for no list', async () => {
        window.location.hash = '#settings/games/oot';
        const fetched = stub(() => ({ problem: null, games: [] }));
        const base = pluginView().games[0];
        if (!base) throw new Error('the fixture has a game');
        const soh = pluginView({
            id: 'soh',
            games: [{ ...base, id: 'oot', title: 'Ocarina of Time' }],
        });
        const unpaired = pairingApi({ view: { asker: 'unpaired', hasMain: true } });
        const r = settings({ plugins: pluginsApi({ plugins: [soh] }), pairing: unpaired });
        await settle();
        expect(r.text()).not.toContain('● Allowed');
        expect(fetched.mock.calls.some(c => String(c[0]).startsWith('/api/permissions'))).toBe(
            false,
        );
    });

    it('SETTINGS-415: a game the PC says must agree to the files again is asked on its page, and the yes goes to the PC with the game’s id', async () => {
        window.location.hash = '#settings/permissions/oot';
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            problem: null,
                            games: [{ ...game('allowed', true), filesAgain: true }],
                        }),
                    ),
                ),
            ),
        );
        const acceptFiles = vi.fn(async () => {});
        const grants = [{ folder: '~/Games/Ship', pattern: '*.o2r' }];
        const soh = pluginView({
            id: 'soh',
            files: {
                lines: [{ folder: '~/Games/Ship', files: 'the .o2r file' }],
                grants,
                accepted: true,
                problem: null,
            },
        });
        const r = settings({ plugins: pluginsApi({ plugins: [soh] }, { acceptFiles }) });
        await settle();
        act(() => r.click(r.button('Agree to these files')));
        expect(acceptFiles).toHaveBeenCalledWith('soh', grants, 'oot');
    });

    it.each([
        ['while its game runs', true],
        ['never for the last game played', false],
    ])('SETTINGS-893: a plugin says Playing %s', (_when, running) => {
        const listed = pluginView();
        const gameId = listed.games[0]?.id ?? '';
        expect(gameId).not.toBe('');
        const r = settings({
            isGameRunning: running,
            gameId,
            plugins: pluginsApi({ plugins: [listed] }),
        });
        open(r, 'Plugins');
        expect(r.container.querySelectorAll('.plugin-row')).toHaveLength(1);
        expect(r.container.querySelectorAll('.plugin-row .plugin-playing')).toHaveLength(
            running ? 1 : 0,
        );
    });
});
