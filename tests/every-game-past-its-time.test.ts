import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { MabelDaemon } from '@mabelguide/daemon';
import type { GameState } from '@mabelguide/sdk';
import { packCatalogOf } from '../packages/daemon/src/cli/loaded-packs.js';
import { posixHost } from '../packages/daemon/src/game-folders/folder-host.js';
import { loadPlugins } from '../packages/daemon/src/plugins/loader.js';
import { ProblemLog } from '../packages/daemon/src/problems/problem-log.js';
import { ProblemRoutes } from '../packages/daemon/src/problems/problem-routes.js';
import { buildPlugin } from '../packages/sdk/build/build-plugin.mjs';
import { problemsAt } from '../tools/demo-open-daemon.mjs';
import { reachedBy } from '../tools/demo-reach.mjs';
import { gameParts, openedLines, TWICE } from '../tools/ui-check-every-game.mjs';

/*
 * The demo's part over a made-up plugin whose first game never ends, in a real daemon with the real
 * sandbox and its budgets; only the pages are left out, for a reader of what the daemon sends them.
 * A loop runs out its budget on the real clock, several times: the time given is room, not a budget.
 */
const ROOM_MS = 120_000;
const ROOT = path.resolve(__dirname, '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-past-time-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** Builds plugin `id`, whose games' views are the code given for each; resolves to its plugins folder. */
async function built(id: string, views: Record<string, string>): Promise<string> {
    const source = path.join(root, id, 'plugin');
    fs.mkdirSync(source, { recursive: true });
    const builds = [{ id: 'abc', name: 'g.exe', kind: 'program' }];
    const games = Object.keys(views).map(game => ({ id: game, title: game, builds }));
    const manifest = { id, name: id, version: '0.1.0', sdkApi: 5, minSdk: '0.63.0', games };
    fs.writeFileSync(path.join(source, 'manifest.json'), JSON.stringify(manifest));
    fs.writeFileSync(
        path.join(source, 'live.ts'),
        `const pack = (id, describeState) => ({ id, title: id, world: { unitsPerMeter: 1 }, describeState,
    catalogue: { items: [], counters: [], flagSets: [], inventoryLayouts: [], missions: [], collectibles: [], reference: [], chips: [], pinRules: [] } });
const packs = [${Object.entries(views)
            .map(([game, code]) => `pack('${game}', () => { ${code} })`)
            .join(', ')}];
export default { id: '${id}', packs, sources: packs.map(({ id }) => ({ gameId: id, stateSchemaVersion: 2, capabilities: [],
    executableHints: [id + '.exe'], supportedBuildIds: new Map([['abc', { region: 'us' }]]), createSession: () => null })) };`,
    );
    const plugins = path.join(root, id, 'plugins');
    await buildPlugin({
        srcDir: source,
        outDir: path.join(plugins, id),
        testedWith: ['2.3.0'],
        alias: {
            '@mabelguide/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
            '@mabelguide/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
        },
    });
    return plugins;
}

const STATE: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'hall',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    counters: {},
};

/** What `startOpenDaemon` gives, from the sources in place of a build. */
async function startHere(plugins: string) {
    const home = fs.mkdtempSync(path.join(root, 'home-'));
    const coreVersion = '2.3.0';
    const log = new ProblemLog({
        file: path.join(home, 'problems.json'),
        coreVersion,
        log: () => undefined,
    });
    const loaded = await loadPlugins([plugins], {
        coreVersion,
        log: () => undefined,
        onProblem: (record, said) => void log.add(record, said),
        gameFolders: {
            home,
            folders: [],
            steamLibraries: [],
            never: [],
            dropped: [],
            homePath: home,
            host: posixHost,
            buildFoldersProblem: null,
        },
    });
    const daemon = new MabelDaemon({
        port: 0,
        webDistDir: home,
        localAssetsDir: home,
        configDir: home,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    daemon.setPacks(packCatalogOf(loaded, { localAssetsDir: home }));
    daemon.setProblems({
        log,
        routes: new ProblemRoutes({ log, coreVersion, webDistDir: home, os: 'test' }),
    });
    await daemon.start();
    const url = `http://127.0.0.1:${daemon.port}/`;
    return {
        url,
        async play(game: string): Promise<unknown> {
            const response = await fetch(`${url}api/packs/${game}`);
            /* a state of its own, as each read is: a pack's views are kept by the state they are of */
            daemon.ingestGameState(game, 2, [], { ...STATE });
            return response.json();
        },
        problems: () => problemsAt(url),
        async stop() {
            await daemon.stop();
            for (const sandbox of loaded.sandboxes.values()) sandbox.dispose();
        },
    };
}

/** Whether a page that opens now is sent `game`'s views: they follow the state, so one pong is a full wait. */
async function viewsCome(url: string, game: string): Promise<boolean> {
    const socket = new WebSocket(url.replace('http', 'ws') + 'ws');
    const sent: string[] = [];
    await new Promise<void>((resolve, reject) => {
        socket.on('error', reject);
        socket.on('pong', () => resolve());
        socket.on('message', (data: Buffer) => {
            sent.push(data.toString('utf8'));
            if (sent.at(-1)?.includes('"state:full"')) socket.ping();
        });
    });
    socket.close();
    return sent.some(text => text.includes('"pack:views"') && text.includes(`"${game}"`));
}

/** Runs the part over the plugin; resolves to what it said of it and what failed. */
async function openedOf(id: string, views: Record<string, string>) {
    const plugins = await built(id, views);
    const plugin = { id, version: '0.1.0', games: Object.keys(views).map(game => ({ id: game })) };
    const failures: string[] = [];
    let started = 0;
    const parts = gameParts([plugin], {
        launch: () => Promise.resolve({ raw: null, close: () => Promise.resolve() }),
        nextPort: () => Promise.resolve(0),
        expect: (where: string, ok: boolean, text: string) => {
            if (!ok) failures.push(`${where}: ${text}`);
        },
        startDaemon: () => {
            started += 1;
            return startHere(plugins);
        },
        pagesOf: () => ({
            claim: () => Promise.resolve(),
            open: async ({ demo, game }: { demo: { url: string }; game: string }) => [
                {
                    where: game,
                    tabs: ['Map', 'Inventory', 'Missions'],
                    hasViews: await viewsCome(demo.url, game),
                },
            ],
        }),
    });
    for (const part of parts) await part.run();
    const { lines } = openedLines([plugin], reachedBy('every-game'), reachedBy(TWICE));
    return { failures, lines, started };
}

const LOOP = 'for (;;);';
const FINE = "return ['in the hall'];";

describe('a game whose code is past its time', { timeout: ROOM_MS }, () => {
    it('DEMO-83: one that never ends fails, and isn’t counted as opened', async () => {
        const { failures, lines } = await openedOf('looping', { loops: LOOP });
        expect(failures).toHaveLength(1);
        expect(failures[0]).toContain('loops: past its time twice, the second time by itself');
        expect(lines).toEqual(['ui:demo: looping 0.1.0: 0 of 1 games opened, 1 twice: loops']);
    });

    it('DEMO-83: the games after it are each judged on their own code, over a Mabel that never ran over', async () => {
        const throws = (what: string) => `throw new Error('no ${what}');`;
        const { failures, lines, started } = await openedOf('mixed', {
            loops: LOOP,
            'throws-one': throws('first'),
            fine: FINE,
            'throws-two': throws('second'),
        });
        expect(failures.filter(text => text.startsWith('loops'))).toHaveLength(1);
        expect(failures.join('\n')).toMatch(/throws-one: Mabel listed: .*no first/);
        expect(failures.join('\n')).toMatch(/throws-two: Mabel listed: .*no second/);
        expect(failures.filter(text => text.startsWith('fine'))).toEqual([]);
        expect(lines).toEqual(['ui:demo: mixed 0.1.0: 1 of 4 games opened, 1 twice: loops']);
        expect(started).toBe(3);
    });

    it('DEMO-83: what the first look found is said, though only the second counts', async () => {
        const said = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const looks = [
            [
                { id: 1, kind: 'over-time', text: 'slow' },
                { id: 2, kind: 'threw', text: 'no hall' },
            ],
            [],
        ];
        const failures: string[] = [];
        const [part] = gameParts([{ id: 'passing', version: '0.1.0', games: [{ id: 'once' }] }], {
            launch: () => Promise.resolve({ raw: null, close: () => Promise.resolve() }),
            nextPort: () => Promise.resolve(0),
            expect: (where: string, ok: boolean, text: string) => {
                if (!ok) failures.push(`${where}: ${text}`);
            },
            startDaemon: () =>
                Promise.resolve({
                    url: '',
                    play: () => Promise.resolve({ catalogue: { reference: [] } }),
                    problems: () => Promise.resolve(looks.shift()),
                    stop: () => Promise.resolve(),
                }),
            pagesOf: () => ({
                claim: () => Promise.resolve(),
                open: () =>
                    Promise.resolve([
                        { where: 'once', tabs: ['Map', 'Inventory', 'Missions'], hasViews: true },
                    ]),
            }),
        });
        try {
            await part?.run();
            expect(said.mock.calls.flat()).toContain(
                'ui:demo: once: found the first time: Mabel listed: no hall',
            );
        } finally {
            said.mockRestore();
        }
        expect(failures).toEqual([]);
    });
});
