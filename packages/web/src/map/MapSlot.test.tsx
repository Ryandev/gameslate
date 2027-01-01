import type { BuildAsk } from '@mabelguide/sdk';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { MapSlot, NoMap } from './MapSlot.js';
import { oneLayerMap, packData, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { mapPanelProps } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { MayChange } from '../panels/PluginFiles.js';

/* The Map with no map for the place, from the app model: what NoMap hands the placeholder. */
function model(over: object = {}): Parameters<typeof NoMap>[0]['m'] {
    return {
        gameId: 'g',
        gameState: state({ phase: 'title', locationId: 'menus' }),
        pack: undefined,
        localAssets: { extraction: 'built' },
        loc: { locationTitle: 'Menus', locMeta: undefined },
        nudge: { nudgeCard: null, runMapNudge: () => Promise.resolve() },
        registryStatus: 'ready',
        mapsOlderBy: null,
        shell: { openPlugin: () => undefined },
        live: { consent: null },
        ...over,
    } as unknown as Pick<
        AppModel,
        | 'gameId'
        | 'gameState'
        | 'pack'
        | 'localAssets'
        | 'loc'
        | 'nudge'
        | 'registryStatus'
        | 'mapsOlderBy'
        | 'shell'
        | 'live'
    >;
}

describe('NoMap', () => {
    it('MAP-35: a game on its title screen says the map shows once you are playing', () => {
        const t = render(<NoMap m={model()} />);
        expect(t.text()).toContain(
            "On the game's title screen: the map shows once you're playing.",
        );
    });

    it('MAP-101: where there is no map, older maps are said once, and the line opens the game page in Settings', () => {
        const opened: string[] = [];
        const t = render(
            <NoMap
                m={model({
                    mapsOlderBy: 'plugin-a',
                    shell: { openGame: (id: string) => opened.push(id) },
                })}
            />,
        );
        expect(t.container.querySelectorAll('.plugin-job-note')).toHaveLength(1);
        expect(t.text()).toContain('maps and pictures were built with an older version');
        t.click(t.button(/Rebuild in the cog/));
        expect(opened).toEqual(['g']);
    });

    it('MAP-100: where there is no map, current or never built maps add no line', () => {
        const t = render(<NoMap m={model()} />);
        expect(t.text()).not.toContain('older version');
    });

    const plugins = (job: object | null) => ({
        plugins: [],
        job,
        hidden: [],
        known: [],
        refused: [],
        installError: null,
        switchesProblem: null,
        foldersError: null,
        blocks: { problem: null, games: [], folders: [] },
        reading: [],
    });
    const running = (gameId: string) => ({
        id: 1,
        gameId,
        folder: 'f',
        state: 'running',
        total: 10,
        done: 4,
        built: 4,
        upToDate: 0,
        failed: 0,
        notes: [],
        failures: [],
    });
    const stubPlugins = (body: object) => {
        const fetchFn = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body))));
        vi.stubGlobal('fetch', fetchFn);
        return fetchFn;
    };
    const settle = () =>
        act(async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
        });
    afterEach(() => vi.unstubAllGlobals());

    describe('FIRSTRUN-25: what the Map says of building maps follows what the page offers', () => {
        const unbuilt = {
            gameId: 'oot',
            gameState: state({ phase: 'in_stage', locationId: 'forest' }),
            loc: { locationTitle: 'Forest', locMeta: undefined },
            pack: { buildsAssets: true },
            localAssets: { extraction: 'not-built' },
        };
        const body = (build: Partial<BuildAsk>, accepted: boolean) =>
            questionData(
                questionPlugin({
                    files: { ...questionPlugin().files, accepted },
                    games: [
                        questionGame({
                            build: {
                                folder: '~/Games/oot',
                                missing: false,
                                declined: true,
                                ended: null,
                                ...build,
                            },
                        }),
                    ],
                }),
            );
        const said = async (data: object, mayChange: boolean) => {
            stubPlugins(data);
            const t = render(
                <MayChange.Provider value={mayChange}>
                    <NoMap m={model(unbuilt)} />
                </MayChange.Provider>,
            );
            await settle();
            const line = t.container.querySelector('.empty-panels-card p')?.textContent ?? '';
            const out = { line, allow: t.container.textContent?.includes('Allow and build') };
            t.unmount();
            return out;
        };

        it('on a page that may not change plugins it says only to answer on the PC or a paired device', async () => {
            const r = await said(body({}, true), false);
            expect(r.line).toBe('Answer on the PC or a paired device.');
        });

        it("after Not now, with the Map's own Build maps button drawn, it points below", async () => {
            const r = await said(body({}, true), true);
            expect(r.line).toMatch(/none are built yet: press "Build maps" below\.$/);
        });

        it('with the files ask (Allow and build) drawn, it points below too', async () => {
            const r = await said(body({}, false), true);
            expect(r.allow).toBe(true);
            expect(r.line).toMatch(/press "Build maps" below\.$/);
        });

        it('with no button on the page (no folder holds the game) it points at nothing', async () => {
            const r = await said(body({ folder: null }, true), true);
            expect(r.line).toMatch(/none are built yet\.$/);
            expect(r.line).not.toMatch(/Build maps|cog/);
        });
    });

    it("MAP-45: for a game whose maps the PC builds, the PC's running build of this game is said where the map will be; another game's build is not", async () => {
        const building = { pack: { buildsAssets: true }, localAssets: { extraction: 'not-built' } };
        stubPlugins(plugins(running('g')));
        const t = render(
            <NoMap m={model({ ...building, gameState: state({ locationId: 'e1m1' }) })} />,
        );
        await settle();
        expect(t.text()).toContain("Building this level's map…");
        /* the count is the notification area's (MAP-53), not the Map's */
        expect(t.text()).not.toContain('4 of 10');
        t.unmount();
        stubPlugins(plugins(running('other')));
        const other = render(
            <MayChange.Provider value>
                <NoMap m={model({ ...building, gameState: state({ locationId: 'e1m1' }) })} />
            </MayChange.Provider>,
        );
        await settle();
        expect(other.text()).not.toContain('Building');
        expect(other.text()).toContain('none are built yet');
        other.unmount();
    });

    it('MAP-45: a failed build that built nothing says so; one where only some parts failed leaves the Map its own words', async () => {
        const building = { pack: { buildsAssets: true }, localAssets: { extraction: 'not-built' } };
        const m = () => model({ ...building, gameState: state({ locationId: 'e1m1' }) });
        stubPlugins(plugins({ ...running('g'), state: 'failed', done: 10, built: 0, failed: 10 }));
        const none = render(<NoMap m={m()} />);
        await settle();
        expect(none.text()).toContain('The map could not be built: 10 of 10 parts failed');
        none.unmount();
        stubPlugins(plugins({ ...running('g'), state: 'failed', done: 10, built: 9, failed: 1 }));
        const some = render(<NoMap m={m()} />);
        await settle();
        expect(some.text()).not.toContain('could not be built');
        some.unmount();
        /* one that built some, then stopped with a reason, says the reason */
        stubPlugins(
            plugins({
                ...running('g'),
                state: 'failed',
                built: 9,
                failed: 1,
                error: 'out of memory',
            }),
        );
        const why = render(<NoMap m={m()} />);
        await settle();
        expect(why.text()).toContain('The map could not be built: out of memory');
        why.unmount();
        /* a finished build is not said */
        stubPlugins(plugins({ ...running('g'), state: 'done', done: 10, built: 10 }));
        const done = render(<NoMap m={m()} />);
        await settle();
        expect(done.text()).not.toMatch(/Building|could not be built/);
        done.unmount();
    });

    it('MAP-45: a game whose maps the PC does not build asks the PC for no build', async () => {
        const fetchFn = stubPlugins(plugins(running('g')));
        const t = render(<NoMap m={model({ pack: { buildsAssets: false } })} />);
        await settle();
        expect(fetchFn).not.toHaveBeenCalled();
        t.unmount();
    });

    /* MAP-82: the plugin's files not yet agreed to, so the PC builds nothing and the Map asks */
    const grants = [{ folder: '~/Games/g', pattern: '*.z64' }];
    const pluginOf = (
        over: {
            accepted?: boolean;
            on?: boolean;
            blocked?: boolean;
            gameBlocked?: boolean;
            declined?: boolean;
        } = {},
    ) => ({
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        untested: false,
        updateNotices: [],
        installed: null,
        notices: false,
        author: null,
        credits: [],
        features: {
            live: { available: true, on: true },
            assets: { available: true, on: over.on ?? true },
        },
        mayRead: [],
        files: {
            lines: [{ folder: '~/Games/g', files: 'every .z64 file' }],
            grants,
            accepted: over.accepted ?? false,
            problem: null,
        },
        games: [
            {
                id: 'g',
                title: 'Game',
                sources: [
                    { label: 'Mine', folder: '~/Games/g', blocked: over.blocked ?? false },
                    { label: 'Other', folder: '~/Other', blocked: false },
                ],
                unoffered: [],
                blocked: over.gameBlocked ?? false,
                maps: { state: 'none' },
                /* the PC's answer: the first folder that is not blocked holds the files */
                build: {
                    folder: over.blocked ? '~/Other' : '~/Games/g',
                    missing: false,
                    declined: over.declined ?? true,
                    ended: null,
                } as BuildAsk,
            },
        ],
    });
    const paired = (page: React.ReactElement) => (
        <MayChange.Provider value>{page}</MayChange.Provider>
    );
    const asking = { pack: { buildsAssets: true }, localAssets: { extraction: 'not-built' } };
    const stubPluginsOf = (view: object, job: object | null = null) =>
        stubPlugins({ ...plugins(job), plugins: [view] });

    it('MAP-82: files not yet agreed to are listed on the Map with Allow and build', async () => {
        stubPluginsOf(pluginOf());
        const t = render(paired(<NoMap m={model(asking)} />));
        await settle();
        expect(t.text()).toContain('Reads .z64 files from:~/Games/g');
        expect(t.button('Allow and build')).toBeDefined();
        t.unmount();
    });

    it('FIRSTRUN-10, 12: while the shell asks "Build the maps for <game>?" the Map keeps quiet; after Not now, as the PC says it, it offers MAP-82’s ask again', async () => {
        stubPluginsOf(pluginOf({ declined: false }));
        const asked = render(paired(<NoMap m={model(asking)} />));
        await settle();
        expect(asked.button('Allow and build')).toBeUndefined();
        asked.unmount();
        stubPluginsOf(pluginOf({ declined: true }));
        const declined = render(paired(<NoMap m={model(asking)} />));
        await settle();
        expect(declined.button('Allow and build')).toBeDefined();
        declined.unmount();
    });

    it('FIRSTRUN-12: Allow and build on the Map forgets the Not now once the build has started', async () => {
        const fetchFn = stubPluginsOf(pluginOf({ declined: true }));
        const t = render(paired(<NoMap m={model(asking)} />));
        await settle();
        t.click(t.button('Allow and build'));
        await settle();
        await settle();
        const posted = (fetchFn.mock.calls as unknown as Array<[string, { body?: string }?]>)
            .filter(([, init]) => init?.body !== undefined)
            .map(call => call[0]);
        expect(posted).toEqual(['/api/plugins/files', '/api/jobs/start', '/api/build-question']);
        t.unmount();
    });

    it('FIRSTRUN-13, 15, 19: a page that may not answer is told in one line on the Map, and a game whose files are not found is said on the Map, with a way to Settings', async () => {
        stubPluginsOf(pluginOf({ declined: false }));
        const viewer = render(<NoMap m={model(asking)} />);
        await settle();
        expect(viewer.text()).toContain('Answer on the PC or a paired device');
        expect(viewer.button('Allow and build')).toBeUndefined();
        viewer.unmount();
        const gone = pluginOf({ declined: false });
        const game = gone.games[0];
        if (game) game.build = { folder: null, missing: true, declined: false, ended: null };
        stubPluginsOf(gone);
        const opened: string[] = [];
        const t = render(
            paired(
                <NoMap
                    m={model({ ...asking, shell: { openGame: (id: string) => opened.push(id) } })}
                />,
            ),
        );
        await settle();
        expect(t.text()).toContain("couldn't find this game's files");
        t.click(t.button("Open the game's page in Settings"));
        expect(opened).toEqual(['g']);
        t.unmount();
    });

    it('MAP-82: Allow sends the grants shown, then starts the build from the first unblocked folder', async () => {
        const fetchFn = stubPluginsOf(pluginOf({ blocked: true }));
        const t = render(paired(<NoMap m={model(asking)} />));
        await settle();
        t.click(t.button('Allow and build'));
        await settle();
        await settle();
        const posts = (fetchFn.mock.calls as unknown as Array<[string, { body?: string }?]>)
            .filter(([, init]) => init?.body !== undefined)
            .map((call): [string, unknown] => [
                call[0],
                JSON.parse(call[1]?.body ?? '{}') as unknown,
            ]);
        expect(posts).toEqual([
            ['/api/plugins/files', { pluginId: 'demo', grants }],
            ['/api/jobs/start', { gameId: 'g', folder: '~/Other' }],
            /* the page's Not now is forgotten once the build started (FIRSTRUN-12) */
            ['/api/build-question', { gameId: 'g', pluginId: 'demo', declined: false }],
        ]);
        t.unmount();
    });

    it('FIRSTRUN-14: the Map’s own ask builds from the folder the PC names, and none is offered where it names none (a partial source alone)', async () => {
        const named = pluginOf();
        const game = named.games[0];
        if (game) game.build = { folder: '~/Other', missing: false, declined: true, ended: null };
        const fetchFn = stubPluginsOf(named);
        const t = render(paired(<NoMap m={model(asking)} />));
        await settle();
        t.click(t.button('Allow and build'));
        await settle();
        await settle();
        const started = (fetchFn.mock.calls as unknown as Array<[string, { body?: string }?]>)
            .filter(([url]) => url === '/api/jobs/start')
            .map(call => JSON.parse(call[1]?.body ?? '{}') as unknown);
        expect(started).toEqual([{ gameId: 'g', folder: '~/Other' }]);
        t.unmount();
        const none = pluginOf();
        const g2 = none.games[0];
        if (g2) g2.build = { folder: null, missing: false, declined: true, ended: null };
        stubPluginsOf(none);
        const empty = render(paired(<NoMap m={model(asking)} />));
        await settle();
        expect(empty.button('Allow and build')).toBeUndefined();
        empty.unmount();
    });

    it('MAP-82: Cancel hides the ask and sends nothing', async () => {
        const fetchFn = stubPluginsOf(pluginOf());
        const t = render(paired(<NoMap m={model(asking)} />));
        await settle();
        t.click(t.button('Cancel'));
        expect(t.button('Allow and build')).toBeUndefined();
        const posted = (
            fetchFn.mock.calls as unknown as Array<[string, { body?: string }?]>
        ).filter(([, init]) => init?.body !== undefined);
        expect(posted).toEqual([]);
        t.unmount();
    });

    it('MAP-82: no ask once the files are agreed to, with map building off, or while a build runs', async () => {
        for (const [view, job] of [
            [pluginOf({ accepted: true }), null],
            [pluginOf({ on: false }), null],
            [pluginOf({ gameBlocked: true }), null],
            [pluginOf(), running('g')],
        ] as const) {
            stubPluginsOf(view, job);
            const t = render(paired(<NoMap m={model(asking)} />));
            await settle();
            expect(t.button('Allow and build')).toBeUndefined();
            t.unmount();
        }
    });

    it('MAP-80: a build the PC started at once says it is getting the files ready, before it has listed its parts', async () => {
        stubPlugins(plugins({ ...running('g'), total: 0, done: 0, built: 0 }));
        const t = render(paired(<NoMap m={model(asking)} />));
        await settle();
        expect(t.text()).toContain("Getting the game's files ready…");
        t.unmount();
    });

    it('MAP-82: a page that may not change plugins is offered no ask, whatever the PC holds', async () => {
        stubPluginsOf(pluginOf());
        const t = render(<NoMap m={model(asking)} />);
        await settle();
        expect(t.button('Allow and build')).toBeUndefined();
        expect(t.text()).not.toContain('Reads .z64 files from:~/Games/g');
        t.unmount();
    });

    it('MAP-89: a refused start after Allow and build is still said once the ask has gone', async () => {
        let accepted = false;
        const fetchFn = vi.fn((url: string, init?: { body?: string }) => {
            if (url === '/api/plugins/files') accepted = true;
            if (url === '/api/jobs/start')
                return Promise.resolve(
                    new Response(JSON.stringify({ error: 'a job is already running' }), {
                        status: 400,
                    }),
                );
            const body = { ...plugins(null), plugins: [pluginOf({ accepted })] };
            return Promise.resolve(new Response(JSON.stringify(init?.body ? {} : body)));
        });
        vi.stubGlobal('fetch', fetchFn);
        const t = render(paired(<NoMap m={model(asking)} />));
        await settle();
        t.click(t.button('Allow and build'));
        await settle();
        await settle();
        await settle();
        expect(t.button('Allow and build')).toBeUndefined();
        expect(t.text()).toContain('a job is already running');
        t.unmount();
    });

    it('MAP-89: a refusal ends when a build runs, and is not said under another game', async () => {
        vi.useFakeTimers();
        try {
            let accepted = false;
            let job: object | null = null;
            vi.stubGlobal(
                'fetch',
                vi.fn((url: string, init?: { body?: string }) => {
                    if (url === '/api/plugins/files') accepted = true;
                    if (url === '/api/jobs/start')
                        return Promise.resolve(
                            new Response(JSON.stringify({ error: 'a folder is blocked' }), {
                                status: 400,
                            }),
                        );
                    const body = { ...plugins(job), plugins: [pluginOf({ accepted })] };
                    return Promise.resolve(new Response(JSON.stringify(init?.body ? {} : body)));
                }),
            );
            const t = render(paired(<NoMap m={model(asking)} />));
            const tick = (ms: number) =>
                act(async () => {
                    await vi.advanceTimersByTimeAsync(ms);
                });
            await tick(100);
            t.click(t.button('Allow and build'));
            await tick(100);
            expect(t.text()).toContain('a folder is blocked');
            t.rerender(paired(<NoMap m={model({ ...asking, gameId: 'h' })} />));
            await tick(100);
            expect(t.text()).not.toContain('a folder is blocked');
            t.rerender(paired(<NoMap m={model(asking)} />));
            await tick(100);
            expect(t.text()).toContain('a folder is blocked');
            job = running('g');
            await tick(1100);
            job = null;
            await tick(1100);
            expect(t.text()).not.toContain('a folder is blocked');
            t.unmount();
        } finally {
            vi.useRealTimers();
        }
    });

    it('MAP-98: the Map looks at the PC every second at first, so a build it started at once is said soon', async () => {
        vi.useFakeTimers();
        try {
            const fetchFn = stubPlugins(plugins(null));
            const t = render(paired(<NoMap m={model(asking)} />));
            await act(async () => {
                await vi.advanceTimersByTimeAsync(3500);
            });
            expect(fetchFn.mock.calls.length).toBeGreaterThanOrEqual(4);
            t.unmount();
        } finally {
            vi.useRealTimers();
        }
    });
});

/* SPOILERS-40: the Map is given the pack's catalogue by the slot, not only by its own props. */
describe('MapSlot', () => {
    afterEach(() => vi.unstubAllGlobals());

    const floors = () => {
        const map = oneLayerMap([]);
        const [base] = map.layers;
        if (!base) throw new Error('no layer');
        return {
            ...map,
            layers: [
                { ...base, id: 'main', name: 'Main stage' },
                { ...base, id: 'bonus', name: 'Secret stage', revealWhen: { mission: 'rescue' } },
                { ...base, id: 'last', name: 'Last stage' },
            ],
        };
    };
    const slot = (
        flags: Record<string, boolean>,
        followMemo = {
            now: { current: false },
            press: { current: null },
            level: { current: null },
            game: { current: null },
            resume: { current: false },
            layer: { current: null },
        },
    ) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
        const p = mapPanelProps();
        const gameState = state({ position: null, flags });
        const pack = packData({
            missions: [{ id: 'rescue', title: 'Rescue', group: 'main', done: { flag: 'rescued' } }],
        });
        const noop = () => undefined;
        const m = {
            prefs: { mapOptions: p.mapOptions, setMapOptions: noop },
            live: { positionRef: { current: null }, trailRef: { current: [] } },
            gameId: 'game',
            gameState,
            pack,
            pinRules: [],
            pinCategories: [],
            nav: { openPanelOptions: null, setOpenPanelOptions: noop },
            localAssets: {
                maps: new Set(),
                meshes: new Set(),
                navs: new Set(),
                rev: 0,
                imageExt: 'webp',
                actors: new Set(),
                icons: new Set(),
            },
            loc: { activeObjectiveIds: new Set(), difficultyUnknown: false, placeTitle: 'Street' },
            locMap: floors(),
            pins: {
                manualDoneForGame: new Set(),
                customPinsForLocation: [],
                upsertPin: noop,
                deletePin: noop,
                togglePinDone: noop,
                resetManualPins: noop,
            },
            nudge: { dismissNudge: noop, runMapNudge: noop, continueNudgeInChat: noop },
            way: { plotRouteToLandmark: noop, plotRouteThrough: noop, setWaypointFromAction: noop },
            spot: { getSpotHint: () => null, askAiAboutSpot: () => Promise.resolve(null) },
            mapsBuild: null,
            actorNotes: undefined,
            collectibleLoad: { status: 'idle', bySet: {} },
            manifest: null,
            shell: {
                followMemo,
                cellFocus: null,
                leaveCellFocus: noop,
                markCellFocusApplied: noop,
            },
            spoilers: { scope: scopeAt('left', { state: gameState, catalogue: pack.catalogue }) },
        } as unknown as AppModel;
        const r = render(
            underSpoilers(
                <MapSlot m={m} place={{ title: 'Street' }} />,
                scopeAt('left', { state: gameState, catalogue: pack.catalogue }),
            ),
        );
        return [...r.container.querySelectorAll('button.fl-btn')].map(b => b.textContent);
    };

    it('SPOILERS-40: lists a floor gated on a mission once the mission is done, and not before', () => {
        expect(slot({ rescued: true })).toEqual(['Main stage', 'Secret stage', 'Last stage']);
        expect(slot({ rescued: false })).toEqual(['Main stage', 'Last stage']);
    });

    it('MAP-311: the Map slot hands the panel the Follow memory: one on arrival comes on', () => {
        const memo = {
            now: { current: false },
            press: { current: null },
            level: { current: null },
            game: { current: null },
            resume: { current: true },
            layer: { current: null },
        };
        const names = slot({ rescued: true }, memo);
        expect(names.length).toBeGreaterThan(0);
        expect(memo.resume.current).toBe(false);
    });
});
