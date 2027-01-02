import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { engineStopped, loadQuickJs, SANDBOX_LIMITS } from '@mabelguide/sdk/host';
import type { GameMemory } from '@mabelguide/sdk/plugin';
import { sessionOn } from '@mabelguide/sources';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import {
    loadRigPlugins,
    newRigRoot,
    RIG_STATE,
    rigMemory,
    rigViews,
    writeRigByGame,
    writeRigPlugin,
    type RigCode,
} from '../testing/open-rig.js';
import { EnginePluginOpener } from './engine-opener.js';
import { packProvidersOf, packSourceOf, type LoadedPlugins } from './loader.js';
import { CLOSE_AFTER_MS } from './opener-keys.js';
import { SessionDoor } from './plugin-opener.js';

/* A plugin whose code never ends while its game is read, through the readers' own session and the
 * daemon's opener, on the real clock (PLUGINLOAD-32). */

/* two ways for a call never to end */
const LONG_SEARCH = `const long = 'ab'.repeat(2_000_000); let found = 0;
    for (let i = 0; i < 9_000; i++) found += long.indexOf('bb');`;
const LONG_MATCH = `/^(a+)+$/.test('a'.repeat(40) + 'b');`;
const stateAt = (locationId: string) =>
    `return JSON.stringify(${JSON.stringify({ ...RIG_STATE, locationId })});`;
const STATE = stateAt('here');
/* the third call of each engine's life never ends */
const thirdHangs = (slow: string) => `if (++calls === 3) { ${slow} }`;
/* the longest a slow plugin waits for its restart (REPORTS-55) */
const LONGEST_WAIT_MS = 15 * 60_000;
/* room for a loaded machine; not a budget */
const ROOM_MS = 120_000;

const roots: string[] = [];
afterEach(() => {
    vi.restoreAllMocks();
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/* time that passes between two calls, without waiting for it: the clock itself stays the real one, since on
 * a clock of a test's own no call is watched */
function skipper(): (ms: number) => void {
    const real = performance.now.bind(performance);
    let skippedMs = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => real() + skippedMs);
    return ms => {
        skippedMs += ms;
    };
}
/* the thread stands still and works nothing, as when a busy PC gives Mabel no time */
const standStill = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

async function started(code: RigCode) {
    const root = newRigRoot();
    roots.push(root);
    const write = (id: string, its: RigCode) =>
        writeRigPlugin(root, { id, game: `${id}-game`, code: its });
    write('demo', { views: rigViews('three hearts'), ...code, top: 'let calls = 0;' });
    write('other', { views: rigViews('fine') });
    const door = new SessionDoor();
    let loaded: LoadedPlugins = await loadRigPlugins(root, undefined, door);
    const engines: QuickJSWASMModule[] = [];
    const problems: string[] = [];
    const lines: string[] = [];
    const opener = new EnginePluginOpener({
        loaded: () => loaded,
        log: line => lines.push(line),
        collect: () => undefined,
        onProblem: (record, _said, call) => {
            if (record.source === 'plugin') problems.push(`plugin ${call} ${record.problem.kind}`);
        },
        makeEngine: async () => {
            const engine = await loadQuickJs();
            engines.push(engine);
            return engine;
        },
    });
    door.bind(opener);
    const packs = new PackCatalog(
        packSourceOf(loaded),
        [],
        NO_MISSION_LABELS,
        packProvidersOf(loaded.plugins),
    );
    /* the plugin updated while its game goes on */
    const update = async (its: RigCode) => {
        writeRigPlugin(root, { id: 'demo', game: 'demo-game', version: '1.0.1', code: its });
        loaded = await loadRigPlugins(root, loaded, door);
        opener.reloaded(loaded);
    };
    const read = async (id: string, memory: Partial<GameMemory> = {}) => {
        expect((await opener.open(id)).success).toBe(true);
        const source = loaded.sources.find(s => s.gameId === `${id}-game`);
        if (!source) throw new Error(`no source of ${id}`);
        return sessionOn(source, { ...rigMemory(memory), isGone: () => false });
    };
    const facts = (id: string) =>
        packs.viewsMessage(`${id}-game`, { ...RIG_STATE })?.views.facts ?? null;
    return { engines, problems, lines, opener, packs, loaded, update, read, facts };
}

/* polls as a reader does until `until`, or for long enough that it would have been: a loaded PC may also make
 * one good call slow, and the plugin then waits 30 seconds for its restart (REPORTS-55) */
async function pollUntil(poll: () => unknown, until: () => boolean): Promise<void> {
    for (let polls = 0; polls < 1800 && !until(); polls++) {
        void poll();
        await pause(25);
    }
}

describe('PLUGINLOAD-32: a plugin whose code never ends while its game is read', () => {
    it.each([
        ['one long search after another', LONG_SEARCH],
        ['one match that never ends', LONG_MATCH],
    ])(
        'PLUGINLOAD-32: a poll (%s) is stopped, the plugin restarted once in a new engine, and a second stop leaves it off',
        async (_kind, slow) => {
            const h = await started({ poll: `${thirdHangs(slow)} ${STATE}` });
            const session = await h.read('demo');
            const other = await h.read('other');
            expect(session?.poll()?.locationId).toBe('here');
            await pollUntil(
                () => session?.poll(),
                () => h.problems.length === 1,
            );
            expect(h.problems).toEqual(['plugin poll over-time']);
            /* read again, in an engine of its own, with its views */
            let again: unknown = null;
            await pollUntil(
                () => (again ??= session?.poll() ?? null),
                () => again !== null,
            );
            expect(again).toMatchObject({ locationId: 'here' });
            expect(h.facts('demo')).toEqual(['three hearts']);
            await pollUntil(
                () => session?.poll(),
                () => h.problems.length === 2,
            );
            expect(h.problems).toEqual(['plugin poll over-time', 'plugin poll over-time']);
            /* off now, though asked for longer than the gap between two tries */
            for (let polls = 0; polls < 100; polls++) {
                expect(session?.poll()).toBeNull();
                expect(h.facts('demo')).toBeNull();
                await pause(25);
            }
            expect(h.loaded.sources[0]?.switchedOff?.()).toEqual({ retryInMs: Infinity });
            expect(h.problems).toHaveLength(2);
            /* three engines: this plugin's two, and the other's, which reads and shows on */
            expect(h.engines.map(engineStopped)).toEqual([true, false, true]);
            expect(other?.poll()?.locationId).toBe('here');
            expect(h.facts('other')).toEqual(['fine']);
            /* the page's own data of the game stays */
            expect(h.packs.findData('demo-game')?.title).toBe('demo-game');
            session?.close();
            expect(h.loaded.sources[0]?.switchedOff?.()?.retryInMs).toBeLessThan(60_000);
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-32: views that never end are stopped, the reading says so and goes on in a new engine',
        async () => {
            const h = await started({
                views: `${thirdHangs(LONG_MATCH)} ${rigViews('three hearts')}`,
            });
            const session = await h.read('demo');
            expect(h.facts('demo')).toEqual(['three hearts']);
            expect(h.facts('demo')).toEqual(['three hearts']);
            expect(h.facts('demo')).toBeNull();
            expect(h.engines.map(engineStopped)).toEqual([true]);
            expect(session?.poll()).toBeNull();
            expect(h.problems).toEqual(['plugin views over-time', 'plugin poll over-time']);
            let state: unknown = null;
            await pollUntil(
                () => (state ??= session?.poll() ?? null),
                () => state !== null,
            );
            expect(state).toMatchObject({ locationId: 'here' });
            expect(h.facts('demo')).toEqual(['three hearts']);
            expect(h.engines).toHaveLength(2);
            session?.close();
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-32: a wrapped game whose views never end has none after the second stop, until it ends',
        async () => {
            const h = await started({ views: LONG_MATCH });
            const release = h.opener.holdForGame('demo', 'demo-game');
            await h.opener.open('demo');
            await pollUntil(
                () => h.facts('demo'),
                () => h.problems.length === 2,
            );
            for (let states = 0; states < 40; states++) {
                expect(h.facts('demo')).toBeNull();
                await pause(25);
            }
            expect(h.engines.map(engineStopped)).toEqual([true, true]);
            expect(h.opener.switchedOff('demo')).toEqual({ retryInMs: Infinity });
            release();
            /* the next game waits only as long as any slow plugin does */
            expect(h.opener.switchedOff('demo')?.retryInMs).toBeLessThan(60_000);
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-32: a session whose start never ends is not made, twice at most, and then not asked for',
        async () => {
            const h = await started({ createSession: LONG_MATCH });
            const source = h.loaded.sources[0];
            expect(await h.read('demo')).toBeNull();
            expect(source?.switchedOff?.()).toEqual({ retryInMs: 0 });
            expect(await h.read('demo')).toBeNull();
            expect(source?.switchedOff?.()).toEqual({ retryInMs: Infinity });
            expect(await h.opener.open('demo')).toEqual({ success: false, kind: 'switched-off' });
            expect(h.engines.map(engineStopped)).toEqual([true, true]);
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-32: an end of a session that never ends is stopped, and the next game is read in a new engine',
        async () => {
            const h = await started({ closeSession: LONG_MATCH });
            const other = await h.read('other');
            const session = await h.read('demo');
            expect(session?.poll()?.locationId).toBe('here');
            session?.close();
            expect(h.problems).toEqual(['plugin closeSession over-time']);
            expect(h.engines.map(engineStopped)).toEqual([false, true]);
            expect(other?.poll()?.locationId).toBe('here');
            const next = await h.read('demo');
            expect(next?.poll()?.locationId).toBe('here');
            expect(h.engines.map(engineStopped)).toEqual([false, true, false]);
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-32: a good poll that a busy PC holds up, time after time, never leaves its plugin off',
        async () => {
            const skip = skipper();
            let isHeldUp = false;
            const h = await started({ poll: `__gsHost.read(h, "0", 1); ${STATE}` });
            const session = await h.read('demo', {
                read: (_address, length) => {
                    const isSlow = isHeldUp;
                    /* put down first: nothing after a stop runs */
                    isHeldUp = false;
                    if (isSlow) standStill(SANDBOX_LIMITS.pollWallMs + 1_000);
                    return rigMemory().read(0n, length);
                },
            });
            for (let times = 1; times <= 4; times++) {
                isHeldUp = true;
                void session?.poll();
                expect(h.engines.filter(engineStopped)).toHaveLength(times);
                expect(h.opener.switchedOff('demo')?.retryInMs).toBeLessThan(Infinity);
                /* the waits of a slow plugin decide, and no longer than they */
                skip(LONGEST_WAIT_MS);
                let again: unknown = null;
                await pollUntil(
                    () => (again ??= session?.poll() ?? null),
                    () => again !== null,
                );
                expect(again).toMatchObject({ locationId: 'here' });
            }
            expect(h.lines.filter(line => line.includes('this PC was busy'))).toHaveLength(4);
            session?.close();
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-32: a wrapped game that stands still keeps its plugin off, also when another of its games ends',
        async () => {
            const skip = skipper();
            const h = await started({ views: LONG_MATCH });
            const release = h.opener.holdForGame('demo', 'demo-game');
            const other = h.opener.holdForGame('demo', 'second-game');
            await h.opener.open('demo');
            await pollUntil(
                () => h.facts('demo'),
                () => h.problems.length === 2,
            );
            for (const letGo of [() => undefined, other]) {
                letGo();
                skip(2 * CLOSE_AFTER_MS);
                for (let states = 0; states < 20; states++) {
                    expect(h.facts('demo')).toBeNull();
                    await pause(25);
                }
                expect(h.opener.switchedOff('demo')).toEqual({ retryInMs: Infinity });
            }
            expect(h.engines.map(engineStopped)).toEqual([true, true]);
            release();
            expect(h.opener.switchedOff('demo')?.retryInMs).toBeLessThan(60_000);
        },
        ROOM_MS,
    );

    it(
        'PLUGINLOAD-32: another version of a plugin left off is read at once, its game still on',
        async () => {
            const h = await started({ poll: LONG_MATCH });
            const session = await h.read('demo');
            await pollUntil(
                () => session?.poll(),
                () => h.problems.length === 2,
            );
            expect(h.opener.switchedOff('demo')).toEqual({ retryInMs: Infinity });
            await h.update({});
            let state: unknown = null;
            await pollUntil(
                () => (state ??= session?.poll() ?? null),
                () => state !== null,
            );
            expect(state).toMatchObject({ locationId: 'here' });
            session?.close();
        },
        ROOM_MS,
    );
});

/* a plugin with a file for each game, loaded as a launch wrapper loads it: its games' sessions are made in the
 * load's own engine, with no opener behind them */
async function wrapped(codes: Record<string, RigCode>) {
    const root = newRigRoot();
    roots.push(root);
    const withViews = Object.entries(codes).map(([game, code]): [string, RigCode] => [
        game,
        { views: rigViews('three hearts'), ...code, top: 'let calls = 0;' },
    ]);
    writeRigByGame(root, 'demo', Object.fromEntries(withViews));
    const lines: string[] = [];
    const loaded = await loadRigPlugins(root, undefined, new SessionDoor(), {
        gamesOpenHere: true,
        log: line => lines.push(line),
    });
    expect(loaded.refused).toEqual([]);
    const sourceOf = (game: string) => {
        const source = loaded.sources.find(s => s.gameId === game);
        if (!source) throw new Error(`no source of ${game}`);
        return source;
    };
    const read = (game: string) =>
        sessionOn(sourceOf(game), { ...rigMemory(), isGone: () => false });
    const stops = () => lines.filter(line => line.includes('stopped past its time'));
    return { lines, loaded, sourceOf, read, stops };
}

describe('PLUGINLOAD-32: the same under a launch wrapper, for a plugin with a file for each game', () => {
    it(
        'PLUGINLOAD-32: a poll that never ends is stopped, its game read once more in a new engine, and then left off until it ends',
        async () => {
            const h = await wrapped({
                slow: { poll: `${thirdHangs(LONG_MATCH)} ${stateAt('the slow place')}` },
                fine: { poll: stateAt('the fine place') },
            });
            const session = h.read('slow');
            const other = h.read('fine');
            expect(session?.poll()?.locationId).toBe('the slow place');
            expect(other?.poll()?.locationId).toBe('the fine place');
            await pollUntil(
                () => session?.poll(),
                () => h.stops().length === 1,
            );
            let again: unknown = null;
            await pollUntil(
                () => (again ??= session?.poll() ?? null),
                () => again !== null,
            );
            expect(again).toMatchObject({ locationId: 'the slow place' });
            /* the other game of the plugin lost its engine too, and is read again */
            let otherAgain: unknown = null;
            await pollUntil(
                () => (otherAgain ??= other?.poll() ?? null),
                () => otherAgain !== null,
            );
            expect(otherAgain).toMatchObject({ locationId: 'the fine place' });
            await pollUntil(
                () => session?.poll(),
                () => h.stops().length === 2,
            );
            expect(h.stops()).toEqual([
                '[plugins] demo slow: stopped past its time; restarting once',
                '[plugins] demo slow: stopped past its time; off until its game is started again',
            ]);
            for (let polls = 0; polls < 100; polls++) {
                expect(session?.poll()).toBeNull();
                await pause(25);
            }
            expect(h.sourceOf('slow').switchedOff?.()).toEqual({ retryInMs: Infinity });
            expect(h.stops()).toHaveLength(2);
            session?.close();
            /* the next game waits only as long as any slow plugin does */
            expect(h.sourceOf('slow').switchedOff?.()?.retryInMs).toBeLessThan(60_000);
            other?.close();
        },
        ROOM_MS,
    );

    it(
        "PLUGINLOAD-32: a page's views that never end are stopped twice at most, and the game's data stays",
        async () => {
            const h = await wrapped({ slow: { views: LONG_MATCH } });
            const packs = new PackCatalog(
                packSourceOf(h.loaded),
                [],
                NO_MISSION_LABELS,
                packProvidersOf(h.loaded.plugins),
            );
            await pollUntil(
                () => packs.viewsMessage('slow', { ...RIG_STATE }),
                () => h.stops().length === 2,
            );
            for (let states = 0; states < 40; states++) {
                expect(packs.viewsMessage('slow', { ...RIG_STATE })).toBeNull();
                await pause(25);
            }
            expect(h.stops()).toHaveLength(2);
            expect(packs.findData('slow')?.title).toBe('slow');
        },
        ROOM_MS,
    );
});
