import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobStatus } from '@mabelguide/sdk';
import { pluginsApi, pluginView } from '../testing/plugins.js';
import { render } from '../testing/render.js';
import { gameCrumbs } from '../settings/game-crumbs.js';
import { GamesPage } from './GamesPage.js';
import { PermissionStates } from './GamePermissionRow.js';
import { PermissionsListingSchema } from '../settings/permissions-state.js';

const baseGame = pluginView().games[0];
if (baseGame === undefined) throw new Error('the fixture has a game');
const plugins = [
    pluginView({
        id: 'n64',
        name: 'Nintendo 64',
        version: '0.159.33',
        games: [
            { ...baseGame, id: 'mk', title: 'Mario Kart' },
            { ...baseGame, id: 'ys', title: 'Yoshi’s Story' },
        ],
    }),
    pluginView({
        id: 'idtech1',
        name: 'idTech 1',
        games: [{ ...baseGame, id: 'doom', title: 'Doom' }],
    }),
];

const at = async (hash: string) => {
    await act(async () => {
        window.location.hash = hash;
        await new Promise(done => setTimeout(done, 0));
    });
};
beforeEach(() => {
    window.location.hash = '';
});
afterEach(() => {
    window.location.hash = '';
});

function page(
    over: {
        playingId?: string | null;
        mayChange?: boolean;
        api?: ReturnType<typeof pluginsApi>;
    } = {},
) {
    const api = over.api ?? pluginsApi({ plugins });
    const r = render(
        <GamesPage
            api={api}
            playingId={over.playingId ?? null}
            mayChange={over.mayChange ?? true}
        />,
    );
    return { api, ...r };
}
const rowOf = (r: ReturnType<typeof render>, name: string) =>
    [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')].find(a =>
        a.textContent?.includes(name),
    );
const type = (r: ReturnType<typeof render>, value: string) => {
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

describe('SETTINGS-371, 372, 373: the Games list', () => {
    it('SETTINGS-440: says how many, then Systems with their counts, and no heading per plugin', () => {
        const r = page();
        expect(r.text()).toContain('3 games Mabel can follow.');
        const groups = [...r.container.querySelectorAll('.settings-group-title')].map(
            e => e.textContent,
        );
        expect(groups).toEqual(['Find a game', 'Systems']);
        const rows = [...r.container.querySelectorAll('a.settings-row')].map(a => a.textContent);
        expect(rows).toEqual(['idTech 11', 'Nintendo 642']);
        expect(rowOf(r, 'Mario Kart')).toBeUndefined();
    });

    it('SETTINGS-441: a system’s row opens its games, at its own address', async () => {
        const r = page();
        r.click(rowOf(r, 'Nintendo 64'));
        expect(window.location.hash).toBe('#settings/games/system/n64');
        /* a system's own page doesn't repeat the system under each game (SETTINGS-491) */
        expect(rowOf(r, 'Mario Kart')?.textContent).toBe('Mario Kart');
        expect(rowOf(r, 'Yoshi')).toBeDefined();
        expect(rowOf(r, 'Doom')).toBeUndefined();
        expect(r.container.querySelector('input')).toBeNull();
        await at('#settings/games');
        expect(rowOf(r, 'Doom')).toBeUndefined();
        expect(rowOf(r, 'idTech 1')).toBeDefined();
    });

    it('SETTINGS-441: a system the PC does not list opens the list', async () => {
        await at('#settings/games/system/nope');
        const r = page();
        expect(r.text()).toContain('Systems');
    });

    it('SETTINGS-445: a game named as its plugin is printed once in its row', () => {
        const r = page({
            api: pluginsApi({
                plugins: [
                    pluginView({
                        id: 'bl',
                        name: 'Blasphemous',
                        games: [{ ...baseGame, id: 'bl1', title: 'Blasphemous' }],
                    }),
                ],
            }),
        });
        type(r, 'blasph');
        expect(rowOf(r, 'Blasphemous')?.textContent).toBe('Blasphemous');
    });

    it('SETTINGS-372: the game being played is first, apart, with a mark and the word Playing', () => {
        const r = page({ playingId: 'ys' });
        const titles = [...r.container.querySelectorAll('.settings-group-title')].map(
            e => e.textContent,
        );
        expect(titles).toEqual(['Find a game', 'Playing now', 'Systems']);
        expect(rowOf(r, 'Yoshi')?.textContent).toContain('▶ Playing');
        expect(page().text()).not.toContain('Playing now');
    });

    it('SETTINGS-373, SETTINGS-442: typing lists the matches as rows, with no Systems group', () => {
        const r = page();
        expect(r.container.querySelector('input')?.getAttribute('placeholder')).toBe(
            'Name or console',
        );
        type(r, 'yoshi');
        expect(rowOf(r, 'Mario Kart')).toBeUndefined();
        expect(rowOf(r, 'Yoshi')).toBeDefined();
        expect(r.text()).not.toContain('Systems');
        type(r, 'nintendo');
        expect(rowOf(r, 'Mario Kart')).toBeDefined();
        expect(rowOf(r, 'Doom')).toBeUndefined();
        expect(window.location.hash).toBe('');
        type(r, 'zelda');
        expect(r.text()).toContain('No game matches.');
        expect(r.container.querySelectorAll('a.settings-row')).toHaveLength(0);
    });
});

describe('SETTINGS-374, 375, 379: a game’s page', () => {
    it('SETTINGS-374: one tap opens the game at its address; its crumb is its title', async () => {
        const r = page();
        r.click(rowOf(r, 'Nintendo 64'));
        r.click(rowOf(r, 'Mario Kart'));
        expect(window.location.hash).toBe('#settings/games/mk');
        expect(r.container.querySelector('.game-system')?.textContent).toBe('Nintendo 64');
        const none = { game: null, system: null };
        const crumbs = gameCrumbs({ ...none, game: 'mk' }, { plugins }, () => {});
        expect(crumbs.map(c => [c.label, c.href])).toEqual([['Mario Kart', '#settings/games/mk']]);
        expect(gameCrumbs({ ...none, game: 'nope' }, { plugins }, () => {})).toEqual([]);
        const system = gameCrumbs({ ...none, system: 'n64' }, { plugins }, () => {});
        expect(system.map(c => [c.label, c.href])).toEqual([
            ['Nintendo 64', '#settings/games/system/n64'],
        ]);
        await at('#settings/games');
        expect(r.container.querySelector('.game-system')).toBeNull();
    });

    it('SETTINGS-374: an id the PC does not list opens the list', async () => {
        await at('#settings/games/nope');
        const r = page();
        expect(r.text()).toContain('Find a game');
    });

    it('SETTINGS-375: Provided by names the plugin and its version, and links to its page', async () => {
        await at('#settings/games/mk');
        const r = page();
        const row = rowOf(r, 'Provided by');
        expect(row?.textContent).toContain('Nintendo 64');
        expect(row?.textContent).toContain('0.159.33');
        expect(row?.getAttribute('href')).toBe('#settings/plugins/n64');
    });

    it('SETTINGS-379: the game going from the PC’s list takes the address back to the list', async () => {
        await at('#settings/games/mk');
        const r = page();
        expect(r.container.querySelector('.game-system')).not.toBeNull();
        const [first, second] = plugins;
        if (!first || !second) throw new Error('fixture');
        const next = pluginsApi({ plugins: [{ ...first, games: first.games.slice(1) }, second] });
        r.rerender(<GamesPage api={next} playingId={null} mayChange />);
        await at(window.location.hash);
        expect(window.location.hash).toBe('#settings/games');
        expect(r.container.querySelector('.game-system')).toBeNull();
    });
});

const running = (gameId: string): JobStatus => ({
    id: 3,
    gameId,
    folder: '~/Steam/rerelease',
    state: 'running',
    total: 4,
    done: 1,
    built: 0,
    upToDate: 0,
    failed: 0,
    notes: [],
    failures: [],
});

describe('SETTINGS-376, 377, 378: the Maps block', () => {
    it('SETTINGS-376, 377: Build starts the build the Plugins page starts, for the first folder', async () => {
        await at('#settings/games/doom');
        const r = page();
        expect(r.text()).toContain('Maps are built as you play');
        r.click(r.button('Build'));
        expect(r.api.startJob).toHaveBeenCalledWith('doom', '~/Steam/rerelease');
        expect(r.text()).toContain(
            'Your PC builds them slowly while you play, starting with where you are.',
        );
    });

    it('SETTINGS-376, 377: a running build of this game says so and Stop cancels it', async () => {
        await at('#settings/games/doom');
        const r = page({ api: pluginsApi({ plugins, job: running('doom') }) });
        expect(r.text()).toContain('Building every map…');
        expect(r.button('Build')).toBeUndefined();
        r.click(r.button('Stop'));
        expect(r.api.cancelJob).toHaveBeenCalledTimes(1);
    });

    it('SETTINGS-377: a refusal is shown at the button', async () => {
        await at('#settings/games/doom');
        const api = pluginsApi({ plugins }, { startJob: () => Promise.reject(new Error('Busy.')) });
        const r = page({ api });
        r.click(r.button('Build'));
        await act(async () => void (await new Promise(done => setTimeout(done, 0))));
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe('Busy.');
    });

    it('SETTINGS-377: files not yet accepted: Review files asks first, and Allow accepts then builds', async () => {
        await at('#settings/games/doom');
        const unaccepted = plugins.map(p => ({
            ...p,
            files: { lines: [], grants: [], accepted: false, problem: null },
        }));
        const r = page({ api: pluginsApi({ plugins: unaccepted }) });
        r.click(r.button('Review files'));
        expect(r.api.startJob).not.toHaveBeenCalled();
        r.click(r.button('Allow and build'));
        await act(async () => void (await new Promise(done => setTimeout(done, 0))));
        expect(r.api.acceptFiles).toHaveBeenCalledWith('idtech1', []);
        expect(r.api.startJob).toHaveBeenCalledWith('doom', '~/Steam/rerelease');
    });

    it('SETTINGS-377: Build is not pressable while another game builds, nor while a start is pending', async () => {
        await at('#settings/games/doom');
        const other = page({ api: pluginsApi({ plugins, job: running('heretic') }) });
        expect(other.button('Build')?.disabled).toBe(true);
        other.unmount();
        let release: () => void = () => undefined;
        const slow = pluginsApi(
            { plugins },
            { startJob: () => new Promise<void>(done => (release = done)) },
        );
        const r = page({ api: slow });
        expect(r.button('Build')?.disabled).toBe(false);
        r.click(r.button('Build'));
        expect(r.button('Build')?.disabled).toBe(true);
        await act(async () => {
            release();
            await new Promise(done => setTimeout(done, 0));
        });
        expect(r.button('Build')?.disabled).toBe(false);
    });

    it('SETTINGS-377: a refusal ("Busy.") goes when the other build ends, and does not outlive it', async () => {
        await at('#settings/games/doom');
        const refuse = { startJob: () => Promise.reject(new Error('Busy.')) };
        const r = page({ api: pluginsApi({ plugins }, refuse) });
        r.click(r.button('Build'));
        await act(async () => void (await new Promise(done => setTimeout(done, 0))));
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe('Busy.');
        r.rerender(
            <GamesPage
                api={pluginsApi({ plugins, job: running('heretic') }, refuse)}
                playingId={null}
                mayChange
            />,
        );
        r.rerender(<GamesPage api={pluginsApi({ plugins }, refuse)} playingId={null} mayChange />);
        expect(r.container.querySelector('[role="alert"]')).toBeNull();
    });

    it('SETTINGS-377: a device that may not change things sees no button', async () => {
        await at('#settings/games/doom');
        const r = page({ mayChange: false });
        expect(r.text()).toContain('Maps are built as you play');
        expect(r.container.querySelectorAll('.game-maps button')).toHaveLength(0);
    });

    it('SETTINGS-378, 489: Build and Stop are both outlined, and nothing has a title', async () => {
        await at('#settings/games/doom');
        const r = page();
        expect(r.button('Build')?.className).toContain('settings-btn-plain');
        r.rerender(
            <GamesPage
                api={pluginsApi({ plugins, job: running('doom') })}
                playingId={null}
                mayChange
            />,
        );
        expect(r.button('Stop')?.className).toContain('settings-btn-plain');
        expect(r.container.querySelectorAll('[title]')).toHaveLength(0);
        expect(
            [...r.container.querySelectorAll('button')].every(b =>
                /^[A-Za-z …]+$/.test(b.textContent ?? ''),
            ),
        ).toBe(true);
    });
});

describe('SETTINGS-480, SETTINGS-481: a game’s Permissions row', () => {
    const listing = PermissionsListingSchema.parse({
        problem: null,
        games: [
            {
                gameId: 'mk',
                title: 'Mario Kart',
                plugin: { id: 'n64', name: 'Nintendo 64' },
                status: 'asks-first',
                problem: null,
                filesAgain: false,
                switches: {
                    read: { on: true, usable: true },
                    live: { on: true, usable: true },
                    folders: [],
                },
            },
        ],
    });
    const open = async (list: typeof listing | null, id: string) => {
        await at(`#settings/games/${id}`);
        return render(
            <PermissionStates.Provider value={list}>
                <GamesPage api={pluginsApi({ plugins })} playingId={null} mayChange />
            </PermissionStates.Provider>,
        );
    };

    it('SETTINGS-480: sits above Provided by, says the game’s state, and links to its permissions', async () => {
        const r = await open(listing, 'mk');
        const rows = [...r.container.querySelectorAll<HTMLAnchorElement>('a.settings-row')];
        const at0 = rows.findIndex(a => a.textContent?.includes('Permissions'));
        const by = rows.findIndex(a => a.textContent?.includes('Provided by'));
        expect(at0).toBeGreaterThanOrEqual(0);
        expect(at0).toBeLessThan(by);
        expect(rows[at0]?.textContent).toContain('● Asks first');
        expect(rows[at0]?.getAttribute('href')).toBe('#settings/permissions/mk');
    });

    it('SETTINGS-481: no row where the PC sent no list, or none for this game', async () => {
        expect((await open(null, 'mk')).text()).not.toContain('Permissions');
        expect((await open(listing, 'ys')).text()).not.toContain('Permissions');
    });
});

describe('FILES-32, FILES-33, GAMEDIR-07: a game with no folder offered says why, on its own page', () => {
    const lookedFor = [
        { folder: '~/Games/ShipOfHarkinian', files: 'oot.o2r' },
        { folder: '~/Downloads/soh', files: 'oot.o2r' },
    ];
    const pageOf = async (
        over: Partial<typeof baseGame>,
        data: { foldersError?: string | null; mayChange?: boolean } = {},
    ) => {
        await at('#settings/games/soh');
        const game = { ...baseGame, id: 'soh', title: 'Ship', sources: [], ...over };
        const api = pluginsApi({
            plugins: [pluginView({ id: 'soh-plugin', name: 'Ship plugin', games: [game] })],
            foldersError: data.foldersError ?? null,
        });
        return page({ api, mayChange: data.mayChange ?? true });
    };

    it('FILES-32: says which files it looked for and where, each folder in an element of its own', async () => {
        const r = await pageOf({ lookedFor });
        const note = [...r.container.querySelectorAll('.plugin-job-note')].find(n =>
            n.textContent?.startsWith("We couldn't find"),
        );
        expect(note?.textContent).toBe(
            "We couldn't find oot.o2r. Looked in ~/Games/ShipOfHarkinian, ~/Downloads/soh; put it in one of these.",
        );
        expect(note?.querySelectorAll('.plugin-looked-folder')).toHaveLength(2);
    });

    it('FILES-19: not said while the PC cannot tell where it may look', async () => {
        const r = await pageOf({ lookedFor }, { foldersError: 'Can’t tell' });
        expect(r.text()).not.toContain("We couldn't find");
    });

    it('FILES-33: a game that builds no maps says that, not that no files were found', async () => {
        const r = await pageOf({});
        expect(r.text()).toContain('Mabel builds no maps for this game');
        expect(r.text()).not.toContain('No game files were found');
        expect(r.text()).not.toContain("We couldn't find");
    });

    it('SETTINGS-596, GAMEDIR-07: "No game files were found" is not said above a found folder, only without one; the found one is linked to', async () => {
        const r = await pageOf({
            lookedFor,
            found: { id: 'o1', folder: '~/Apps/soh', lines: [], places: [], asked: [] },
        });
        expect(r.text()).toContain('A folder was found for Ship: it waits for your answer');
        expect(r.text()).not.toContain('No game files were found');
        expect(r.text()).not.toContain("We couldn't find");
        const link = [...r.container.querySelectorAll('a')].find(a =>
            a.textContent?.includes('Answer on its permissions page'),
        );
        expect(link?.getAttribute('href')).toBe('#settings/permissions/soh');
        r.unmount();
        const without = await pageOf({ lookedFor: [] });
        expect(without.text()).toContain('No game files were found to build maps from');
        expect(without.text()).toContain('No game files found in the usual places.');
    });

    it('GAMEDIR-50: the found folder is linked to, and said to wait, though a folder already builds', async () => {
        const sources = [
            { label: 'Place', folder: '@agreed', shown: '~/Apps/soh', blocked: false },
        ];
        const r = await pageOf({
            sources,
            found: { id: 'o1', folder: '~/Apps/soh', lines: [], places: [], asked: [] },
        });
        const link = [...r.container.querySelectorAll('a')].find(a =>
            a.textContent?.includes('Answer on its permissions page'),
        );
        expect(link?.getAttribute('href')).toBe('#settings/permissions/soh');
        expect(r.text()).toContain('A folder was found for Ship: it waits for your answer');
        r.unmount();
        const without = await pageOf({ sources });
        expect(without.text()).not.toContain('Answer on its permissions page');
        expect(without.text()).not.toContain('it waits for your answer');
    });

    it('GAMEDIR-49: the reason a folder agreed to is not offered is said on the game’s page', async () => {
        const reason = 'Mabel needs your yes again for ~/Apps/soh: start the game, then answer';
        const r = await pageOf({ lookedFor, unoffered: [{ folder: '~/Apps/soh', reason }] });
        expect(r.text()).toContain(reason);
    });

    it('FIRSTRUN-33: leaves out the extract-assets command on Windows, and keeps it elsewhere', async () => {
        const reply = (pcOs: string) =>
            vi.stubGlobal(
                'fetch',
                vi.fn(() =>
                    Promise.resolve(new Response(JSON.stringify({ pcOs, windowsGames: false }))),
                ),
            );
        for (const [os, said] of [
            ['windows', false],
            ['other', true],
        ] as const) {
            reply(os);
            const r = await pageOf({ lookedFor });
            await act(async () => void (await new Promise(done => setTimeout(done, 0))));
            expect(r.text().includes('~/.local/bin/mabel extract-assets soh')).toBe(said);
            expect(r.text().includes('extract-assets')).toBe(said);
            r.unmount();
        }
        vi.unstubAllGlobals();
    });
});

describe('SETTINGS-45, SETTINGS-141, SETTINGS-597, MAP-119: older maps and a failed build, said in the Maps block', () => {
    const builtAt = '2026-12-01T00:00:00Z';
    const earlier = { pluginId: 'idtech1', name: 'idTech 1', version: '0.0.9' };
    const older = (builtWith: typeof earlier | null) =>
        ({ state: 'built', at: builtAt, code: { state: 'older', builtWith } }) as const;
    const failedJob = (over: Partial<JobStatus> = {}): JobStatus => ({
        ...running('doom'),
        state: 'failed',
        total: 34,
        done: 34,
        built: 0,
        failed: 34,
        ...over,
    });
    const open = async (over: Partial<typeof baseGame>, job: JobStatus | null = null) => {
        await at('#settings/games/doom');
        const game = { ...baseGame, id: 'doom', title: 'Doom', ...over };
        return page({
            api: pluginsApi({ plugins: [pluginView({ games: [game] })], job }),
        });
    };
    const block = (r: ReturnType<typeof render>) => r.container.querySelector('.game-maps');
    const warnings = (r: ReturnType<typeof render>) =>
        [...(block(r)?.querySelectorAll('.plugin-job-note.is-error') ?? [])].map(
            n => n.textContent,
        );
    const notes = (r: ReturnType<typeof render>) =>
        [...(block(r)?.querySelectorAll('.plugin-job-note:not(.is-error)') ?? [])].map(
            n => n.textContent,
        );

    it.each([
        [
            'names the version that built them',
            older(earlier),
            'Maps built with idTech 1 0.0.9, not the installed 0.1.0: rebuild to update them.',
        ],
        [
            'names the other plugin and the installed one when another plugin built them',
            older({ pluginId: 'old', name: 'Old Doom', version: '2.0.0' }),
            'Maps built with Old Doom 2.0.0, not the installed idTech 1 0.1.0: rebuild to update them.',
        ],
        [
            'says a build from before this was recorded is older',
            older(null),
            'Built with an older version: rebuild to get the latest maps.',
        ],
        [
            'says the same of a build from before build times were recorded',
            {
                state: 'unknown',
                reason: 'built before build times were recorded',
                code: { state: 'older', builtWith: null },
            } as const,
            'Built with an older version: rebuild to get the latest maps.',
        ],
    ])(
        'SETTINGS-45: %s, in the attention colour, once, and the headline does not say every map is built',
        async (_what, maps, line) => {
            const r = await open({ maps });
            expect(warnings(r)).toContain(line);
            expect(r.text().split(line)).toHaveLength(2);
            expect(r.text()).not.toContain('Every map is built');
            expect(r.button(/^(Rebuild|Build)$/)?.disabled).toBe(false);
        },
    );

    it('SETTINGS-45: with no folder found it still says so, and how the files were looked for', async () => {
        const r = await open({ sources: [], lookedFor: [], maps: older(earlier) });
        expect(warnings(r)).toContain(
            'Maps built with idTech 1 0.0.9, not the installed 0.1.0: rebuild to update them.',
        );
        expect(r.text()).toContain('No game files found in the usual places.');
    });

    it('SETTINGS-45: a record that cannot be read is a problem, never up to date', async () => {
        const r = await open({ maps: { state: 'unknown', reason: 'EACCES', code: null } });
        expect(r.container.querySelector('.game-maps-headline.is-error')?.textContent).toBe(
            'Can’t tell whether maps are built: EACCES',
        );
    });

    it('SETTINGS-141: says the last build failed from the record with no job on screen, and says nothing when the record holds none', async () => {
        const r = await open({ maps: { state: 'none', lastBuildFailed: true } });
        expect(warnings(r)).toContain('The last build failed.');
        const ok = await open({ maps: { state: 'none' } });
        expect(ok.text()).not.toContain('The last build failed');
    });

    it('SETTINGS-141: a failed job on screen for the game has the only line, with its reason; another game’s does not hide this one’s', async () => {
        const mine = await open(
            { maps: { state: 'none', lastBuildFailed: true } },
            failedJob({ error: 'the disc was unreadable' }),
        );
        expect(mine.text().match(/The last build failed/g)).toHaveLength(1);
        expect(mine.text()).toContain('The last build failed: the disc was unreadable.');
        const other = await open(
            { maps: { state: 'none', lastBuildFailed: true } },
            failedJob({ gameId: 'heretic', error: 'no disc' }),
        );
        expect(other.text().match(/The last build failed/g)).toHaveLength(1);
        expect(other.text()).not.toContain('no disc');
    });

    it('MAP-119: a failed build says why and that the maps shown are the earlier ones', async () => {
        const r = await open(
            { maps: { state: 'none' } },
            failedJob({
                earlierMaps: true,
                failures: [{ label: 'The Holy Line: picture', error: 'd01z01: a webp image' }],
            }),
        );
        expect(r.text()).toContain(
            'The last build failed: The Holy Line: picture: d01z01: a webp image. ' +
                'The maps shown are from the earlier build.',
        );
    });

    it('MAP-119: says the maps shown are the earlier ones only where earlier maps are what is shown', async () => {
        const failures = [{ label: 'Picture', error: 'a webp image' }];
        const text = async (over: Partial<JobStatus>) =>
            (await open({ maps: { state: 'none' } }, failedJob({ failures, ...over }))).text();
        expect(await text({ earlierMaps: false })).toContain(
            'The last build failed: Picture: a webp image.',
        );
        expect(await text({ earlierMaps: false })).not.toContain('earlier build');
        expect(await text({})).not.toContain('earlier build');
        expect(await text({ earlierMaps: true, built: 3, failed: 31 })).not.toContain(
            'earlier build',
        );
        expect(await text({ earlierMaps: true })).toContain(
            'The maps shown are from the earlier build.',
        );
    });

    it('SETTINGS-676, 677, 678: a rebuild that ends with parts failed says so in the headline, tells the reason once, and ends in one full stop', async () => {
        const maps = {
            state: 'built',
            at: '2026-12-01T00:00:00Z',
            code: { state: 'current' },
        } as const;
        const reason = 'Mabel could not save a file. Close other pages and try again.';
        const failures = Array.from({ length: 20 }, (_, i) => ({
            label: `part ${i}`,
            error: reason,
        }));
        const r = await open({ maps }, failedJob({ built: 214, failed: 177, failures }));
        const text = r.text();
        expect(r.container.querySelector('.game-maps-headline')?.textContent).toBe(
            'The last build ended with failures',
        );
        expect(text).not.toContain('Every map is built');
        expect(text.split('Close other pages').length - 1).toBe(1);
        expect(warnings(r)).toEqual([
            `The last build failed: ${reason.replace(/\.$/, '')} (stopped 20 parts).`,
        ]);
        expect(notes(r)).toEqual(['and 157 more parts it did not list']);
    });

    it.each([
        ['a full stop', 'could not read the disc.', 'could not read the disc.'],
        ['two stops', 'could not read the disc..', 'could not read the disc.'],
        ['a question mark', 'could not read the disc?', 'could not read the disc?'],
        ['an exclamation mark', 'could not read the disc!', 'could not read the disc!'],
        ['an ellipsis', 'could not read the disc…', 'could not read the disc…'],
        ['nothing', 'could not read the disc', 'could not read the disc.'],
    ])(
        'SETTINGS-678: a build reason ending in %s ends the line exactly once',
        async (_n, error, line) => {
            const maps = {
                state: 'built',
                at: '2026-12-01T00:00:00Z',
                code: { state: 'current' },
            } as const;
            const r = await open({ maps }, failedJob({ built: 3, error }));
            expect(warnings(r)).toEqual([`The last build failed: ${line}`]);
        },
    );

    it('MAP-119: a failed build with a reason of its own shows that reason once, and its notes', async () => {
        const r = await open(
            { maps: { state: 'none' } },
            failedJob({ error: 'no builder thread started', notes: ['one part was skipped'] }),
        );
        expect(r.text().split('no builder thread started')).toHaveLength(2);
        expect(r.text()).toContain('one part was skipped');
    });
});

describe('SETTINGS-833: a game page says where the game works', () => {
    const wherePlugins = [
        pluginView({
            id: 'pc',
            name: 'PC games',
            games: [
                { ...baseGame, id: 'lin', title: 'Linux Game', where: ['linux'] },
                { ...baseGame, id: 'win', title: 'Windows Game', where: ['proton'] },
                { ...baseGame, id: 'both', title: 'Both Game', where: ['linux', 'proton'] },
                { ...baseGame, id: 'soh', title: 'Listed Game', where: ['windows'] },
                { ...baseGame, id: 'disc', title: 'Disc Game' },
            ],
        }),
    ];
    const line = async (id: string) => {
        await at(`#settings/games/${id}`);
        const r = page({ api: pluginsApi({ plugins: wherePlugins }) });
        return r.container.querySelector('.game-works-with')?.textContent ?? null;
    };

    it.each([
        ['lin', 'Works with: the Linux version.'],
        ['win', 'Works with: the Windows version on Linux, through Proton.'],
        ['both', 'Works with: the Linux version; the Windows version on Linux, through Proton.'],
        ['soh', 'Works with: the Windows version on Windows.'],
        ['disc', null],
    ])('%s', async (id, words) => {
        expect(await line(id)).toBe(words);
    });
});
