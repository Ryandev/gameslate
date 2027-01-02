import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIVE_FILES_SDK } from '@mabelguide/sdk';
import { answering, bundledWorkerEntry, closeWorkers, workerOn } from '../testing/worker-entry.js';
import { newRigRoot, writeRigByGame, writeRigPlugin } from '../testing/open-rig.js';
import { posixHost } from '../game-folders/folder-host.js';
import { loadPlugins, type LoadedPlugins, type LoadOptions } from './loader.js';
import { threadOpener } from './open-on-thread.js';
import { SessionDoor } from './plugin-opener.js';

/* The reload's open of a plugin on a thread of its own (PLUGINLOAD-45): the daemon's loop goes on while a plugin's code
 * is opened, the plugin loads as it loads in the daemon's thread, and a thread that fails refuses the plugin with
 * words and leaves the others (PLUGINLOAD-44). */

let home = '';
let root = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-open-thread-')));
    root = newRigRoot();
});
afterEach(() => {
    closeWorkers();
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
});

const FOLDERS = {
    home: '/home/user',
    folders: ['/home/user/Games'],
    steamLibraries: [],
    never: [],
    dropped: [],
    homePath: '/home/user',
    host: posixHost,
    buildFoldersProblem: null,
};

const load = (more: Partial<LoadOptions> = {}): Promise<LoadedPlugins> =>
    loadPlugins([root], {
        coreVersion: '9.9.9',
        log: () => undefined,
        gameFolders: FOLDERS,
        sdkVersion: LIVE_FILES_SDK,
        route: new SessionDoor(),
        ...more,
    });

/* a thread's file of its own, for the ways a thread can fail */
function stubEntry(source: string): string {
    const file = path.join(home, `stub-${fs.readdirSync(home).length}.mjs`);
    fs.writeFileSync(file, source);
    return file;
}

/* everything a load came to that is data: what the daemon's pages and jobs read */
function dataOf(loaded: LoadedPlugins): unknown {
    return JSON.parse(
        JSON.stringify({
            plugins: loaded.plugins,
            packs: loaded.packs,
            sources: loaded.sources,
            assets: [...loaded.assets].map(([game, assets]) => [
                game,
                { ...assets, wasm: assets.wasm.map(wasm => [wasm.file, wasm.bytes.length]) },
            ]),
            registry: [...loaded.registry],
            refused: loaded.refused,
            byGame: [...loaded.byGame.keys()],
            sandboxes: [...loaded.sandboxes].map(([id, sandbox]) => [id, sandbox.describedSha256]),
        }),
    );
}

/* work for the engine that takes a good while, and ends: the daemon's loop has turns to spare while it runs */
const SOME_WORK = 'let total = 0; for (let i = 0; i < 4_000_000; i++) total += i;';
const GAMES = 'globalThis.__gsAssets = { games: () => ["good-game"] };';

/* How long the daemon's loop was held at a stretch while `work` ran, beside how long the work took: a heartbeat on a
 * timer of its own, and its longest gap. Both grow on a loaded machine, so it is their ratio that is read, never a
 * count of turns (a count of turns rose to 1,823 for an open in the loop's own thread when files ran in parallel). */
async function heldDuring<T>(
    work: Promise<T>,
): Promise<{ longestGapMs: number; totalMs: number; result: T }> {
    let longestGapMs = 0;
    let last = performance.now();
    let running = true;
    const beat = () => {
        const now = performance.now();
        longestGapMs = Math.max(longestGapMs, now - last);
        last = now;
        if (running) setTimeout(beat, 1);
    };
    const started = last;
    setTimeout(beat, 1);
    const result = await work;
    running = false;
    const ended = performance.now();
    return { longestGapMs: Math.max(longestGapMs, ended - last), totalMs: ended - started, result };
}

/* the share of the work's time that the loop was held in one stretch */
const heldShare = (held: { longestGapMs: number; totalMs: number }) =>
    held.longestGapMs / held.totalMs;

describe('PLUGINLOAD-45: the reload opens a plugin on a thread', () => {
    it('PLUGINLOAD-45: the daemon’s loop turns while a plugin is opened, and does not when it is opened in its thread', async () => {
        writeRigPlugin(root, { code: { top: SOME_WORK } });
        const entry = await bundledWorkerEntry(home);
        const openPlugin = threadOpener({ worker: workerOn(entry) });
        const apart = await heldDuring(load({ openPlugin }));
        expect(apart.result.refused).toEqual([]);
        expect(apart.result.plugins).toHaveLength(1);
        const here = await heldDuring(load());
        expect(here.result.plugins).toHaveLength(1);
        /* in the loop's own thread one stretch of the plugin's code holds the loop for most of the open; on the thread
         * the loop is never held for half of it */
        expect(heldShare(here)).toBeGreaterThan(0.5);
        expect(heldShare(apart)).toBeLessThan(0.5);
    }, 60_000);

    it('PLUGINLOAD-45: a plugin loads as it does in the daemon’s thread: its packs, sources, asset games and words', async () => {
        writeRigPlugin(root, {
            id: 'good',
            game: 'good-game',
            assets: GAMES,
            wasm: { 'm.wasm': new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]) },
            code: { views: 'return \'{"facts":["hi"],"statusStrip":null,"timelines":[]}\';' },
        });
        /* one the core refuses by its words, and one whose code throws */
        const old = writeRigPlugin(root, { id: 'old', game: 'old-game' });
        const manifest = JSON.parse(fs.readFileSync(path.join(old, 'manifest.json'), 'utf8'));
        fs.writeFileSync(
            path.join(old, 'manifest.json'),
            JSON.stringify({ ...manifest, sdkApi: manifest.sdkApi + 1 }),
        );
        writeRigPlugin(root, {
            id: 'broken',
            game: 'broken-game',
            code: { top: "throw new Error('no');" },
        });
        writeRigByGame(root, 'bygame', { 'g-one': {}, 'g-two': {} });
        const entry = await bundledWorkerEntry(home);
        const here = await load();
        const apart = await load({ openPlugin: threadOpener({ worker: workerOn(entry) }) });
        expect(here.refused.length).toBeGreaterThanOrEqual(2);
        expect(here.plugins.map(plugin => plugin.manifest.id).sort()).toEqual(['bygame', 'good']);
        expect(dataOf(apart)).toEqual(dataOf(here));
        /* the games' asset code is there for the extraction jobs, as it is for the map builds */
        expect([...apart.assets.keys()]).toEqual(['good-game']);
        expect(apart.byGame.has('g-one')).toBe(true);
    }, 60_000);

    it('PLUGINLOAD-45: a plugin opens on a thread only where its sessions go through the opener', async () => {
        writeRigPlugin(root);
        let opened = 0;
        const openPlugin: NonNullable<LoadOptions['openPlugin']> = () => {
            opened += 1;
            return Promise.resolve('counted');
        };
        const refused = await load({ openPlugin });
        expect(opened).toBe(1);
        expect(refused.refused).toEqual([{ name: 'demo', version: '1.0.0', reason: 'counted' }]);
        /* an extraction makes no route, and a launch wrapper opens its games here */
        const { route: _route, ...noRoute } = { route: 1 };
        void noRoute;
        await loadPlugins([root], {
            coreVersion: '9.9.9',
            log: () => undefined,
            gameFolders: FOLDERS,
            openPlugin,
        });
        await load({ openPlugin, gamesOpenHere: true });
        expect(opened).toBe(1);
    });

    it('PLUGINLOAD-45: the thread is given a folder, a manifest and a version, and gives back data that is read as data', async () => {
        writeRigPlugin(root);
        const seen = stubEntry(
            answering(
                "{ lines: [JSON.stringify(Object.keys(order).sort())], problems: [], answer: { kind: 'refused', reason: 'x'.repeat(900) } }",
            ),
        );
        const lines: string[] = [];
        const loaded = await load({
            openPlugin: threadOpener({ worker: workerOn(seen) }),
            log: line => lines.push(line),
        });
        expect(lines).toContain(JSON.stringify(['coreVersion', 'dir', 'kind', 'manifest']));
        /* a refusal's words are cut where a plugin's own reasons are */
        expect(loaded.refused[0]?.reason).toHaveLength(500);
        const odd = stubEntry(
            answering(
                "{ lines: [], problems: [], answer: { kind: 'opened', opened: { described: 5 } } }",
            ),
        );
        const unread = await load({ openPlugin: threadOpener({ worker: workerOn(odd) }) });
        expect(unread.refused[0]?.reason).toMatch(
            /the open of demo gave an answer nobody can read/,
        );
    });
});

describe('PLUGINLOAD-46: a failure the open met keeps whether the plugin goes on', () => {
    it('PLUGINLOAD-46: the thread’s reply carries goesOn with each problem, so the daemon’s side is told the same as in its own thread', async () => {
        writeRigPlugin(root, { id: 'first', game: 'first-game' });
        const record = "{ source: 'daemon', kind: 'uncaught-exception', frames: [] }";
        const told: boolean[] = [];
        for (const goesOn of [true, false]) {
            const entry = stubEntry(
                answering(
                    `{ lines: [], problems: [{ record: ${record}, call: 'poll', goesOn: ${goesOn} }], answer: { kind: 'refused', reason: 'x' } }`,
                ),
            );
            await load({
                openPlugin: threadOpener({ worker: workerOn(entry) }),
                onProblem: (_problem, _said, _call, goesOn) => told.push(goesOn),
            });
        }
        expect(told).toEqual([true, false]);
    });
});

describe('PLUGINLOAD-46: only a thread that failed is told apart from the plugin’s own fault', () => {
    const failedAfter = async (entry: string) => {
        writeRigPlugin(root, { id: 'first', game: 'first-game' });
        const threadFailed = new Set<string>();
        const loaded = await load({
            openPlugin: threadOpener({ worker: workerOn(entry), threadFailed }),
        });
        return { refused: loaded.refused.length, threadFailed: [...threadFailed] };
    };

    it('PLUGINLOAD-46: a thread that throws or ends is named as failed; a refusal and an open that failed in the plugin’s code are not', async () => {
        expect(await failedAfter(stubEntry("throw new Error('the thread broke');"))).toEqual({
            refused: 1,
            threadFailed: ['first'],
        });
        expect(await failedAfter(stubEntry('process.exit(3);'))).toEqual({
            refused: 1,
            threadFailed: ['first'],
        });
        const says = (answer: string) =>
            stubEntry(answering(`{ lines: [], problems: [], answer: ${answer} }`));
        expect(await failedAfter(says("{ kind: 'failed', why: 'its code threw' }"))).toEqual({
            refused: 1,
            threadFailed: [],
        });
        expect(await failedAfter(says("{ kind: 'refused', reason: 'too new' }"))).toEqual({
            refused: 1,
            threadFailed: [],
        });
    });
});

describe('PLUGINLOAD-44: an open on a thread that fails refuses the plugin, with words', () => {
    const refusalOf = async (entry: string, limitMs?: number) => {
        writeRigPlugin(root, { id: 'first', game: 'first-game' });
        const loaded = await load({
            openPlugin: threadOpener({
                worker: workerOn(entry),
                ...(limitMs ? { limitMs } : {}),
            }),
        });
        return loaded.refused.map(refusal => refusal.reason);
    };

    it('PLUGINLOAD-44: one that throws, one that ends, and one that never answers, each with its own line', async () => {
        expect(await refusalOf(stubEntry("throw new Error('the thread broke');"))).toEqual([
            'failed to load (the open of first failed: the thread broke)',
        ]);
        expect(await refusalOf(stubEntry('process.exit(3);'))).toEqual([
            'failed to load (the open of first stopped (exit 3))',
        ]);
        let turns = 0;
        const timer = setInterval(() => (turns += 1), 5);
        try {
            expect(await refusalOf(stubEntry('setInterval(() => undefined, 1000);'), 300)).toEqual([
                'failed to load (the open of first did not end in time)',
            ]);
        } finally {
            clearInterval(timer);
        }
        expect(turns).toBeGreaterThan(5);
    });
});
