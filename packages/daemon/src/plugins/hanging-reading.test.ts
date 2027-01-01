import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { engineStopped, loadQuickJs } from '@mabelguide/sdk/host';
import { sessionOn } from '@mabelguide/sources';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import {
    loadRigPlugins,
    newRigRoot,
    RIG_STATE,
    rigMemory,
    rigViews,
    writeRigPlugin,
    type RigCode,
} from '../testing/open-rig.js';
import { EnginePluginOpener } from './engine-opener.js';
import { packProvidersOf, packSourceOf } from './loader.js';
import { SessionDoor } from './plugin-opener.js';

/* A plugin whose code never ends while its game is read, through the readers' own session and the
 * daemon's opener, on the real clock (PLUGINLOAD-32). */

/* two ways for a call never to end */
const LONG_SEARCH = `const long = 'ab'.repeat(2_000_000); let found = 0;
    for (let i = 0; i < 9_000; i++) found += long.indexOf('bb');`;
const LONG_MATCH = `/^(a+)+$/.test('a'.repeat(40) + 'b');`;
const STATE = `return JSON.stringify(${JSON.stringify(RIG_STATE)});`;
/* the third call of each engine's life never ends */
const thirdHangs = (slow: string) => `if (++calls === 3) { ${slow} }`;
/* room for a loaded machine; not a budget */
const ROOM_MS = 120_000;

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function started(code: RigCode) {
    const root = newRigRoot();
    roots.push(root);
    const write = (id: string, its: RigCode) =>
        writeRigPlugin(root, { id, game: `${id}-game`, code: its });
    write('demo', { views: rigViews('three hearts'), ...code, top: 'let calls = 0;' });
    write('other', { views: rigViews('fine') });
    const door = new SessionDoor();
    const loaded = await loadRigPlugins(root, undefined, door);
    const engines: QuickJSWASMModule[] = [];
    const problems: string[] = [];
    const opener = new EnginePluginOpener({
        loaded: () => loaded,
        log: () => undefined,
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
    const read = async (id: string) => {
        expect((await opener.open(id)).success).toBe(true);
        const source = loaded.sources.find(s => s.gameId === `${id}-game`);
        if (!source) throw new Error(`no source of ${id}`);
        return sessionOn(source, { ...rigMemory(), isGone: () => false });
    };
    const facts = (id: string) =>
        packs.viewsMessage(`${id}-game`, { ...RIG_STATE })?.views.facts ?? null;
    return { engines, problems, opener, packs, loaded, read, facts };
}

/* polls as a reader does until `until`, or for long enough that it would have been */
async function pollUntil(poll: () => unknown, until: () => boolean): Promise<void> {
    for (let polls = 0; polls < 400 && !until(); polls++) {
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
});
