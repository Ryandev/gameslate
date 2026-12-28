import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SECURITY_NOTICE, type NetworkAccessResponse, type UpdatesResponse } from '@gameslate/sdk';
import { settingsForKind } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { pairingApi } from '../testing/pairing.js';
import { knownPlugin, pluginsApi, pluginView } from '../testing/plugins.js';
import { render, spokenText } from '../testing/render.js';
import { hashOfPlace, SETTINGS_PAGES } from '../settings/settings-route.js';
import { CORE_VERSION } from '../connection/version.js';
import { SettingsPage, type SettingsPageProps } from './SettingsPage.js';

const plugins: PluginsApi = {
    data: null,
    error: null,
    setFeature: vi.fn(async () => {}),
    startJob: vi.fn(async () => {}),
    cancelJob: vi.fn(async () => {}),
    blockGame: vi.fn(async () => {}),
    blockFolder: vi.fn(async () => {}),
    preview: vi.fn(() => Promise.reject(new Error('not looked up'))),
    install: vi.fn(() => Promise.resolve()),
    update: vi.fn(async () => {}),
    installKnown: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    setHidden: vi.fn(async () => {}),
    setAutoUpdate: vi.fn(async () => {}),
    acceptFiles: vi.fn(async () => {}),
    answerFolder: vi.fn(async () => {}),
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
            previous: null,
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

/** Settings with the PC letting other devices connect (NETWORK-09): Share then has its QR code. */
async function sharing() {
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
    const r = settings();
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
            const r = settings({ isGameRunning: false, connectedClients: 1 });
            expect(r.container.querySelector('.settings-head')?.textContent).toContain(
                'No game playing',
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
            expect(headOf(r, 'Games')).toEqual(['Games', '0']);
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
                ['BUTTON', 'Uninstall GameSlate', 'dialog'],
            ]);
            const before = window.location.hash;
            r.click(r.button('Uninstall GameSlate'));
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
            expect(r.text()).not.toContain('Uninstall GameSlate');
        });

        it('SETTINGS-421: there is no Restart GameSlate row or button', () => {
            const r = settings();
            expect(r.text()).not.toMatch(/restart/i);
        });

        it('SETTINGS-422: Factory reset asks once, in the popup, and only its button resets', () => {
            const reset = vi.fn();
            const r = settings({ pairing: pairingApi({ reset }) });
            r.click(r.button('Factory reset'));
            const text = r.container.querySelector('[role="dialog"]')?.textContent ?? '';
            expect(text).toContain('Every device is removed, the main one too.');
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
            expect(r.container.querySelector('[role="dialog"]')).toBeNull();
        });

        it('SETTINGS-422: no Factory reset row where this device may not reset', () => {
            const r = settings({
                pairing: pairingApi({
                    view: { asker: 'paired', name: 'iPad · Safari', hasMain: true },
                }),
            });
            expect(dangerRows(r).map(d => d[1])).toEqual(['Uninstall GameSlate']);
        });
    });

    it('SETTINGS-158: an address for Updates when the PC has no updater shows the list, and the address says so', async () => {
        window.location.hash = '#settings/updates';
        const r = await withUpdates({ updater: false });
        expect(r.container.querySelector('.settings-row')).not.toBeNull();
        expect(window.location.hash).toBe('#settings');
    });

    it('SETTINGS-158: an address for a page that is not in the list shows the list, and the address says so', async () => {
        window.location.hash = '#settings/nope';
        const r = await withUpdates({ updater: false });
        expect(r.container.querySelector('.settings-row')).not.toBeNull();
        expect(window.location.hash).toBe('#settings');
    });

    it('UPDATES-08: an Updates card, before About, only when the PC has an updater', async () => {
        const none = await withUpdates({ updater: false });
        expect(heads(none).map(h => h[0])).not.toContain('Updates');
        leave(none);
        const tester = await withUpdates({
            updater: true,
            installed: '2.4.0',
            on: false,
            lastCheckAt: null,
            status: { kind: 'not-checked' },
            staged: null,
        });
        expect(heads(tester).map(h => h[0])).toEqual([
            'This screen',
            'Spoilers',
            'Chat AI',
            'Connection',
            'Games',
            'Plugins',
            'Permissions',
            'Share with another device',
            'Updates',
            'How to read GameSlate',
            'Storage',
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
            ['This screen', null],
            ['Spoilers', 'What’s left'],
            ['Chat AI', null],
            ['Connection', '● Connected'],
            ['Games', null],
            ['Plugins', null],
            ['Permissions', null],
            ['Share with another device', '1'],
            ['How to read GameSlate', null],
            ['Storage', null],
            ['About', CORE_VERSION],
        ]);
        expect(shown(settings())).toBeNull();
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
        ).toEqual(['How to read GameSlate', 'Storage', 'About']);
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
        expect(r.text()).toContain('GameSlate uses 5.0 MB on your PC.');
        expect(fetcher).toHaveBeenCalledWith('/api/storage', expect.anything());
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
            expect(heads(r)).toHaveLength(11);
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
        open(r, 'How to read GameSlate');
        const marks = [...r.container.querySelectorAll('#settings-reading .reading-key-mark')];
        expect(
            marks.slice(11, 14).map(m => m.querySelector('rect')?.getAttribute('class')),
        ).toEqual(['map-cell-left', 'map-cell-unread', 'map-cell-picked']);
    });

    it('MAP-19: explains the map’s fog over places not explored, by the map’s own class', () => {
        const r = settings();
        open(r, 'How to read GameSlate');
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        expect(rows[14]?.querySelector('.reading-key-mark g.map-unexplored rect')).not.toBeNull();
        expect(rows[14]?.textContent).toBe(
            'A grey shadow on the map: a place you haven’t been to yet.',
        );
    });

    it('COOP-05: explains a co-op partner by the Map’s own partner mark', () => {
        const r = settings();
        open(r, 'How to read GameSlate');
        const rows = [...r.container.querySelectorAll('#settings-reading .reading-key li')];
        expect(rows[15]?.querySelector('.reading-key-mark svg.partner-mark')).not.toBeNull();
        expect(rows[15]?.textContent).toBe(
            'A coloured arrow, Player 2 and up: another player in co-op.',
        );
    });

    it('MAP-50: says lighter ground is higher, beside a light and a dark swatch, not as the veil', () => {
        const r = settings();
        open(r, 'How to read GameSlate');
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
        open(r, 'How to read GameSlate');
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
        open(r, 'How to read GameSlate');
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

    it("REPORTS-25: a stopped line's Details opens About, again on a second tap, and isn't kept as the player's choice", () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
        );
        expect(shown(settings())).toBeNull();
        const r = settings({ problemFocus: { problemId: 3, seq: 1 } });
        expect(shown(r)).toBe('About');
        r.click(r.container.querySelector<HTMLAnchorElement>('.settings-crumbs a') ?? undefined);
        expect(shown(r)).toBeNull();
        r.rerender(<SettingsPage {...props()} problemFocus={{ problemId: 3, seq: 2 }} />);
        expect(shown(r)).toBe('About');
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

    it('SETTINGS-08: has no page switches, and shows the QR code in a pop-up that closes', async () => {
        const r = await sharing();
        expect(r.container.querySelector('.panel-toggle-row')).toBeNull();
        open(r, 'Share');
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

    it('SETTINGS-08: offers Copy link, and closes the QR pop-up with Esc or a tap outside it', async () => {
        const r = await sharing();
        open(r, 'Share');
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

    it('PAIRING-21: says under the link, and under the QR code, what the connection protects and what it does not', async () => {
        const words = SECURITY_NOTICE;
        const r = await sharing();
        open(r, 'Share');
        const share = r.container.querySelector('#settings-share');
        expect(share?.textContent?.replace(/\s+/g, ' ')).toContain(words);
        r.click(r.button('Show QR code'));
        const sheet = r.container.querySelector('[role="dialog"]');
        const shown = [...(sheet?.children ?? [])].map(c => c.className);
        /* under the QR code and the link it shows */
        expect(shown.indexOf('qr-help share-security')).toBeGreaterThan(shown.indexOf('share-url'));
        expect(sheet?.textContent?.replace(/\s+/g, ' ')).toContain(words);
    });

    it("PAIRING-36: says under the link, and under the QR code, the PC's address for a device that can't open its name", async () => {
        const words = "If that doesn't open, use http://192.168.1.250:4310/";
        const r = await sharing();
        open(r, 'Share');
        const share = r.container.querySelector('#settings-share .share-section');
        expect(share?.textContent).toContain(words);
        const parts = [...(share?.children ?? [])].map(c => c.className);
        /* right under the QR code and Copy link buttons */
        expect(parts.indexOf('qr-help share-address')).toBe(parts.indexOf('qr-actions-row') + 1);
        r.click(r.button('Show QR code'));
        const sheet = r.container.querySelector('[role="dialog"]');
        expect(sheet?.textContent).toContain(words);
        const shown = [...(sheet?.children ?? [])].map(c => c.className);
        expect(shown.indexOf('qr-help share-address')).toBe(shown.indexOf('share-url') + 1);
    });

    it('SETTINGS-07: keeps the screen awake from its own section, and says so on its card', () => {
        const onToggleStayAwake = vi.fn();
        const r = settings({ onToggleStayAwake });
        open(r, 'This screen');
        r.click(r.button(/Keep the screen awake/));
        expect(onToggleStayAwake).toHaveBeenCalledOnce();
        leave(r);
        expect(headOf(settings({ stayAwakeOn: true, stayAwakeHeld: true }), 'This screen')).toEqual(
            ['This screen', '● Awake'],
        );
    });

    it('SETTINGS-363: never says Awake while nothing is held, and says so in the row', () => {
        const r = settings({ stayAwakeOn: true, stayAwakeHeld: false });
        expect(headOf(r, 'This screen')).toEqual(['This screen', '● Tap to retry']);
        open(r, 'This screen');
        expect(r.container.textContent).toContain(
            "The browser isn't letting this screen stay awake.",
        );
        leave(r);
        const held = settings({ stayAwakeOn: true, stayAwakeHeld: true });
        open(held, 'This screen');
        expect(held.container.textContent).not.toContain("isn't letting");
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
        "REPORTS-26: About on %s asks for a plugin's own words only if it is the PC",
        async (_who, asker, asks) => {
            const fetched = vi.fn((_url: string) =>
                Promise.resolve(new Response('{}', { status: 404 })),
            );
            vi.stubGlobal('fetch', fetched);
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            const r = settings({ pairing: asker });
            open(r, 'About');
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
            const fetched = vi.fn((_url: string) =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            problem: null,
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
            expect(r.text().includes('Majora with Plugin A: Allowed to read')).toBe(lists);
            expect(r.text().includes('Forget answer')).toBe(lists);
            expect(fetched.mock.calls.some(c => c[0] === '/api/plugins/answers')).toBe(lists);
        },
    );
});

describe('Settings → Permissions, through the page (SETTINGS-390, 392, 394, 397)', () => {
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
        ].find(b => b.textContent?.includes('Let GameSlate read this game'));
        expect(read?.textContent).toContain('● On');
        r.click(read);
        await settle();
        const post = fetched.mock.calls.find(([, init]) => init?.method === 'POST');
        expect(post?.[0]).toBe('/api/permissions/read');
        expect(post?.[1]?.body).toBe(JSON.stringify({ gameId: 'oot', on: false }));
        expect(r.text()).toContain('● Blocked');
        expect(read?.textContent).toContain('○ Off');
    });

    it('SETTINGS-397: a screen that is not paired is told how to add the device and the PC is never asked', async () => {
        const fetched = stub(() => ({ problem: null, games: [] }));
        const unpaired = pairingApi({
            view: { asker: 'unpaired', hasMain: true },
        });
        window.location.hash = '#settings/permissions';
        const r = settings({ pairing: unpaired });
        await settle();
        expect(r.text()).toContain('Add this device from GameSlate on the PC');
        expect(fetched.mock.calls.some(c => String(c[0]).startsWith('/api/permissions'))).toBe(
            false,
        );
    });

    it('SETTINGS-426: a game the PC says must agree to the files again is asked on its page, and the yes goes to the PC with the game’s id', async () => {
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
});
