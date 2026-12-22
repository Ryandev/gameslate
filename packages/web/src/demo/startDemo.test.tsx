import { act } from 'react';
import type * as ReactDomClient from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ServerWsMessageSchema } from '@gameslate/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoData, DemoRoute } from './demoData.js';
import type { DemoLine } from './demoLine.js';
import { state } from '../testing/fixtures.js';
import { staticTransport } from './staticTransport.js';
import type { MapInputs } from './startDemo.js';
import { gameToAskAbout, SPOILERS_KEY, SpoilerPrefsSchema } from '../spoilers/spoiler-prefs.js';
import { RELEASES_URL } from './DemoIntro.js';
import { downloads } from './downloads.js';
import { loadSteps } from './loadSteps.js';
import { firstLocationOf, startDemo } from './startDemo.js';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/* every root the page mounts: startDemo keeps none (the page lives as long as the tab), so the
 * test unmounts them itself, else a render scheduled by a late load-step change runs after the
 * test's environment is gone ("window is not defined", #205) */
const mounted: Root[] = [];
vi.mock('react-dom/client', async importOriginal => {
    const actual = await importOriginal<typeof ReactDomClient>();
    return {
        ...actual,
        createRoot: (...args: Parameters<typeof actual.createRoot>) => {
            const root = actual.createRoot(...args);
            mounted.push(root);
            return root;
        },
    };
});

const hello = ServerWsMessageSchema.parse({
    type: 'hello',
    protocolVersion: 1,
    sessionId: 's1',
    seq: 1,
    hostname: 'demo',
    activeGameId: 'doom',
    stateSchemaVersion: 1,
    unsupportedBuild: null,
    lastSession: null,
});
/* the recording's first reading: the player is in e1m1 (MAP-51) */
const opening: DemoData['messages'][number] = {
    type: 'state:full',
    sessionId: 's',
    seq: 2,
    timestamp: 0,
    gameId: 'doom',
    stateSchemaVersion: 1,
    capabilities: [],
    state: state({ locationId: 'e1m1' }),
};
const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
});
/* what the recording carries of the PC's plugins and built maps: the build job starts from it */
const ROUTES = {
    '/api/plugins': json({
        plugins: [],
        job: null,
        hidden: [],
        known: [],
        refused: [],
        installError: null,
        foldersError: null,
        blocks: { problem: null, games: [], folders: [] },
        reading: [],
    }),
    '/api/maps-built/doom': json({
        plugin: { pluginId: 'p', name: 'P', version: '1.0.0' },
        maps: { state: 'built', at: '2026-12-20T00:00:00.000Z', code: { state: 'current' } },
    }),
};
const WAD = new Uint8Array([1, 2, 3, 4, 5]);
const QJS = new Uint8Array([9, 9]);
const data: DemoData = {
    gameId: 'doom',
    pluginId: 'p',
    inputs: [{ name: 'game.wad', path: 'game/game.wad' }],
    routes: ROUTES,
    messages: [hello],
    sizes: { 'game/game.wad': WAD.length, 'assets/q.wasm': QJS.length },
};
const QJS_PATH = 'assets/q.wasm';
type Deps = Parameters<typeof startDemo>[0];
/* a page's deps: the given map build (nothing built by default), the page's own fetch */
const deps = (over: Partial<Deps> = {}): Deps => ({
    realFetch: realFetch as unknown as typeof fetch,
    quickJsPath: QJS_PATH,
    buildLocalMap: () => Promise.resolve({}),
    ...over,
});
const flush = () =>
    act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });

const realFetchBefore = window.fetch.bind(window);
let realFetch: ReturnType<typeof vi.fn>;
let dataStatus = 200;

beforeEach(() => {
    dataStatus = 200;
    loadSteps.reset();
    downloads.reset();
    document.body.innerHTML =
        '<div id="demo-top"></div><div id="engine-pane"></div><div id="app"></div><div id="demo-foot"></div>';
    realFetch = vi.fn((url: string) =>
        Promise.resolve(
            url === 'demo-data.json'
                ? new Response(JSON.stringify(data), { status: dataStatus })
                : url === 'game/game.wad'
                  ? new Response(WAD)
                  : url === QJS_PATH
                    ? new Response(QJS)
                    : new Response('', { status: 404 }),
        ),
    );
});
afterEach(async () => {
    /* let the page's map build, which startDemo does not wait for, finish its updates first */
    await flush();
    await act(async () => {
        for (const root of mounted.splice(0)) root.unmount();
        await Promise.resolve();
    });
    window.fetch = realFetchBefore;
    document.body.innerHTML = '';
});

describe('the place the recording opens on', () => {
    it("MAP-51: is the first full reading's place, or none when the recording has none", () => {
        expect(firstLocationOf([hello])).toBeUndefined();
        expect(
            firstLocationOf([hello, opening, { ...opening, state: state({ locationId: 'e2m1' }) }]),
        ).toBe('e1m1');
    });
});

describe('starting the demo page', () => {
    it("DEMO-27: the app's first-open spoiler question is answered for the demo's game before the app starts", async () => {
        window.localStorage.clear();
        await act(async () => {
            await startDemo(deps());
        });
        const saved: unknown = JSON.parse(window.localStorage.getItem(SPOILERS_KEY) ?? 'null');
        const prefs = SpoilerPrefsSchema.parse(saved);
        expect(gameToAskAbout(prefs, data.gameId, true)).toBeNull();
        expect(prefs.games[data.gameId]?.level).toBe('all');
        expect(document.querySelector('[role=dialog]')).toBeNull();
    });

    it('DEMO-13: the page mounts its header, the game in its own section, and the footer with the release link and the notices', async () => {
        await act(async () => {
            await startDemo(deps());
        });
        /* the header's title, then the game's section with its own heading (#86: no "Play the
         * game" link: the game stands beside the app, in the first screen) */
        expect(document.querySelector('#demo-top h1')?.textContent).toBe(
            'Play the game, watch the app follow it',
        );
        expect(document.querySelector('#engine-pane section h2')?.textContent).toBe('The game');
        const hrefs = [...document.querySelectorAll('#demo-foot a')].map(a =>
            a.getAttribute('href'),
        );
        expect(hrefs).toContain('https://github.com/Ryandev/gameslate/releases/latest');
        expect(hrefs).toContain('licences/COPYING-freedoom.txt');
    });

    it('DEMO-21, DEMO-37: a map that could not be built fails its step and its job says why, and the app runs on', async () => {
        const logs: unknown[] = [];
        const said: unknown[] = [];
        await act(async () => {
            await startDemo(
                deps({
                    buildLocalMap: () => Promise.reject(new Error('the map took too long')),
                    liveTransport: (d2, _q, line) => {
                        line.subscribe(m => said.push(m));
                        return Promise.resolve(staticTransport(d2.messages, line));
                    },
                }),
            ).catch(e => logs.push(e));
        });
        await flush();
        expect(logs).toEqual([]);
        /* a failed build says nothing was updated */
        expect(said).toEqual([]);
        expect(loadSteps.get().map).toBe('failed');
        const plugins = (await (await window.fetch('/api/plugins')).json()) as {
            job: { state: string; error: string };
        };
        expect(plugins.job).toMatchObject({ state: 'failed', error: 'the map took too long' });
        expect(document.getElementById('app')?.textContent).not.toContain(
            'The demo could not start',
        );
        expect(document.querySelector('#app .fm-shell')).not.toBeNull();
    });

    it("DEMO-37: the app is on the page before the map is built, the PC's answers say nothing is built yet and the job counts; when it ends the map's files are answered and the app's line says so", async () => {
        let finish: (routes: Record<string, DemoRoute>) => void = () => undefined;
        let progress: (done: number, total: number) => void = () => undefined;
        let part: (routes: Record<string, DemoRoute>) => void = () => undefined;
        const firstLocations: Array<string | undefined> = [];
        const given: MapInputs[] = [];
        const built = new Promise<Record<string, DemoRoute>>(resolve => {
            finish = resolve;
        });
        const said: unknown[] = [];
        const factory = (data2: DemoData, _q: Promise<ArrayBuffer>, line: DemoLine) => {
            line.subscribe(m => said.push(m));
            return Promise.resolve(null).then(() => staticTransport(data2.messages, line));
        };
        await act(async () => {
            await startDemo(
                deps({
                    buildLocalMap: (_d, files, hooks) => {
                        given.push(files);
                        progress = hooks.onProgress;
                        part = hooks.onPart;
                        firstLocations.push(hooks.firstLocation);
                        return built;
                    },
                    liveTransport: factory,
                }),
            );
        });
        await flush();
        /* the app before the map: its shell, no outline, and with everything else through (this
         * test's page has no engine to wait for) the list is gone and the app is live while the
         * map builds, its count only in the app (DEMO-44) */
        expect(document.querySelector('#app .fm-shell')).not.toBeNull();
        expect(document.querySelector('#app [data-testid=demo-loading]')).toBeNull();
        expect(
            document.querySelector('#app [data-testid=demo-app-body]')?.hasAttribute('inert'),
        ).toBe(false);
        expect(loadSteps.get()).toMatchObject({
            gameFiles: 'done',
            sandbox: 'done',
            map: 'working',
        });
        /* DEMO-35: the map was given copies of the bytes downloaded once */
        expect([...new Uint8Array(given[0]?.inputs[0]?.bytes ?? new ArrayBuffer(0))]).toEqual([
            ...WAD,
        ]);
        expect([...new Uint8Array(given[0]?.quickJs ?? new ArrayBuffer(0))]).toEqual([...QJS]);
        expect(realFetch.mock.calls.filter(c => c[0] === 'game/game.wad')).toHaveLength(1);
        /* nothing built yet, as a PC says it */
        expect((await window.fetch('/local-assets/doom/assets-manifest.json')).status).toBe(404);
        const maps = (await (await window.fetch('/api/maps-built/doom')).json()) as {
            maps: { state: string };
        };
        expect(maps.maps.state).toBe('none');
        act(() => progress(3, 10));
        const job = async () =>
            ((await (await window.fetch('/api/plugins')).json()) as { job: unknown }).job;
        expect(await job()).toMatchObject({ gameId: 'doom', state: 'running', done: 3, total: 10 });
        expect(loadSteps.mapProgress()).toEqual({ done: 3, total: 10 });
        expect(said).toEqual([]);
        /* MAP-51: the build is told the place the recording opens on (this one opens on none) */
        expect(firstLocations).toEqual([undefined]);
        /* MAP-52, DEMO-36: a part stored while the build goes on is answered at once and said on
         * the line, and the PC still reports the job running, the rest not built */
        act(() => part({ '/local-assets/doom/manifest.json': json({ locations: {} }) }));
        expect((await window.fetch('/local-assets/doom/manifest.json')).status).toBe(200);
        expect((await window.fetch('/local-assets/doom/assets-manifest.json')).status).toBe(404);
        expect(await job()).toMatchObject({ state: 'running', done: 3, total: 10 });
        expect(said).toEqual([{ type: 'assets:updated', gameId: 'doom' }]);
        await act(async () => {
            finish({
                '/local-assets/doom/assets-manifest.json': json({ icons: ['a'] }),
            });
            await built;
        });
        await flush();
        expect(loadSteps.get().map).toBe('done');
        expect(await job()).toMatchObject({ state: 'done' });
        expect((await window.fetch('/local-assets/doom/assets-manifest.json')).status).toBe(200);
        const after = (await (await window.fetch('/api/maps-built/doom')).json()) as {
            maps: { state: string };
        };
        expect(after.maps.state).toBe('built');
        expect(said).toEqual([
            { type: 'assets:updated', gameId: 'doom' },
            { type: 'assets:updated', gameId: 'doom' },
        ]);
    });

    it('DEMO-21, MAP-52: a build that fails after a part was shown takes it back and tells the app, so a map half built is never shown', async () => {
        const said: unknown[] = [];
        await act(async () => {
            await startDemo(
                deps({
                    buildLocalMap: (_d, _files, hooks) => {
                        hooks.onPart({
                            '/local-assets/doom/manifest.json': json({ locations: {} }),
                        });
                        return Promise.reject(new Error('the plugin stopped'));
                    },
                    liveTransport: (d2, _q, line) => {
                        line.subscribe(m => said.push(m));
                        return Promise.resolve(staticTransport(d2.messages, line));
                    },
                }),
            );
        });
        await flush();
        expect((await window.fetch('/local-assets/doom/manifest.json')).status).toBe(404);
        const plugins = (await (await window.fetch('/api/plugins')).json()) as { job: unknown };
        expect(plugins.job).toMatchObject({ state: 'failed', error: 'the plugin stopped' });
        expect(said).toEqual([
            { type: 'assets:updated', gameId: 'doom' },
            { type: 'assets:updated', gameId: 'doom' },
        ]);
    });

    it('DEMO-37: a listener that throws on the update leaves the build done for the PC, and the map step failed with why in the console', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await act(async () => {
            await startDemo(
                deps({
                    buildLocalMap: () => Promise.resolve({}),
                    liveTransport: (d2, _q, line) => {
                        line.subscribe(() => {
                            throw new Error('a listener broke');
                        });
                        return Promise.resolve(staticTransport(d2.messages, line));
                    },
                }),
            ).catch(() => undefined);
        });
        await flush();
        expect(loadSteps.get().map).toBe('failed');
        const plugins = (await (await window.fetch('/api/plugins')).json()) as { job: unknown };
        expect(plugins.job).toMatchObject({ state: 'done' });
        expect(String(err.mock.calls[0]?.[0])).toContain('the app was not told');
        err.mockRestore();
    });

    it('DEMO-03: a recording that cannot be read is thrown, for the page to say so', async () => {
        dataStatus = 500;
        await expect(startDemo(deps())).rejects.toThrow(/demo-data.json: HTTP 500/);
    });

    it('DEMO-23: the app is given the live line when the build has one, and the recording when it has none', async () => {
        const seen: string[] = [];
        const factory = () => {
            seen.push('live');
            return {
                readyState: 0,
                send: () => undefined,
                close: () => undefined,
                onopen: null,
                onclose: null,
                onmessage: null,
            };
        };
        await act(async () => {
            await startDemo(deps({ liveTransport: () => Promise.resolve(factory) }));
        });
        expect(factory).toBeDefined();
        const withLive = document.getElementById('app')?.textContent ?? '';
        expect(seen.length).toBeGreaterThan(0);
        expect(withLive).not.toContain('could not');
        await flush();
        /* DEMO-32: the map is through, and the live step waits for the app's first reading */
        expect(loadSteps.get()).toMatchObject({ map: 'done', live: 'working' });
    });

    it('DEMO-23: a live line that says null leaves the recording in place', async () => {
        let asked = 0;
        await act(async () => {
            await startDemo(
                deps({
                    liveTransport: () => {
                        asked += 1;
                        return Promise.resolve(null);
                    },
                }),
            );
        });
        expect(asked).toBe(1);
        expect(document.getElementById('app')?.textContent ?? '').not.toContain('could not');
        await flush();
        /* DEMO-32: the recording needs no connecting */
        expect(loadSteps.get()).toMatchObject({ map: 'done', live: 'skipped' });
    });

    it('DEMO-10, DEMO-24: the footer is mounted, with the notices and the latest release', async () => {
        await act(async () => {
            await startDemo(deps());
        });
        const hrefs = [...document.querySelectorAll('#demo-foot a')].map(a =>
            a.getAttribute('href'),
        );
        expect(hrefs).toContain(RELEASES_URL);
        expect(hrefs).toContain('licences/SOURCE-OFFER.txt');
    });
});
