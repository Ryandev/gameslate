import { beforeAll, describe, expect, it } from 'vitest';
import { Bytes } from '../index.js';
import type { GameMemory } from '../plugin/index.js';
import { PluginSandbox } from './live-sandbox-core.js';
import { engineStopped, loadQuickJs } from './quickjs-guest.js';
import { FIRST_STALL_WAIT_MS } from './restart-budget.js';
import { SANDBOX_LIMITS } from './sandbox-limits.js';
import type { SandboxCall } from './sandbox-problems.js';

/*
 * REPORTS-63, 64: a call while a game is read is held to its own work, and by the clock on the wall only when it
 * hangs. The two clocks here move apart: `waits` is time the PC gave to others, `works` is the call's own.
 */

const { callMs, pollMs, pollWallMs } = SANDBOX_LIMITS;
const STATE = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    enemies: [],
    npcs: [],
};
const FACTS = {
    gameId: 'g',
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: [['abc', { region: 'any' }]],
    executableHints: [],
};
const PACK = {
    id: 'g',
    title: 'G',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
};
/* a load long enough for the engine to look at its limits; a poll that first asks the host for time, then goes on as
 * long. The one that hangs does end, seconds later: a limit that doesn't hold fails the test and never hangs the run */
const code = `for (let i = 0; i < 300_000; i++); globalThis.__gs = {
    describe: () => ${JSON.stringify(JSON.stringify({ id: 'demo', packs: [PACK], sources: [FACTS] }))},
    createSession: (game, h) => true,
    poll: h => {
        const how = __gsHost.resolveSymbol(h, 'spend');
        for (let i = 0; i < ({ 1: 300_000_000, 2: 0 }[how] ?? 300_000); i++);
        return ${JSON.stringify(JSON.stringify(STATE))}; },
    closeSession: () => {},
    views: () => { __gsHost.resolveSymbol(1, 'spend'); for (let i = 0; i < 300_000; i++); return ''; },
};`;

let engine: Awaited<ReturnType<typeof loadQuickJs>>;
beforeAll(async () => {
    engine = await loadQuickJs();
});

function rig() {
    const clock = { now: 0, worked: 0, step: 0, workStep: 0 };
    const next = { waits: 0, works: 0, hangs: false, loops: true };
    const told: Array<[kind: string, call: SandboxCall, goesOn: boolean]> = [];
    const lines: string[] = [];
    const sandbox = new PluginSandbox(engine, code, 'demo', {
        log: line => lines.push(line),
        now: () => (clock.now += clock.step),
        worked: () => (clock.worked += clock.workStep),
        onProblem: (problem, _said, call, goesOn) => told.push([problem.kind, call, goesOn]),
    });
    const memory: GameMemory = {
        buildId: 'abc',
        commandLine: [],
        moduleBase: 0n,
        read: () => new Bytes(new Uint8Array(1)),
        isValidRange: () => true,
        refreshMappings: () => {},
        resolveSymbol: () => {
            clock.now += next.waits + next.works;
            clock.worked += next.works;
            /* a loop that never ends: the PC's time passes, and none of it is the call's */
            clock.step = next.hangs ? 1 : 0;
            if (next.hangs) return 1n;
            return next.loops ? 0n : 2n;
        },
    };
    const { sources, packs } = sandbox.module(sandbox.describe());
    const source = sources[0];
    const views = () => packs[0]?.describeState?.(STATE as never);
    const open = () => source?.createSession(memory) ?? null;
    const late = () => {
        Object.assign(next, { waits: 0, works: pollMs + 1 });
        const session = open();
        expect(session?.poll()).toBeNull();
        next.works = 0;
        return session;
    };
    return { clock, next, told, lines, source, views, open, late };
}

describe('REPORTS-63: what a call may take while a game is read', () => {
    it.each([
        ['waits for the PC almost to the end', pollWallMs - pollMs, pollMs],
        ['only works, all of its time', 0, pollMs],
    ])('REPORTS-63: one that %s gives its state, and nothing is told', (_how, waits, works) => {
        const { next, told, lines, open } = rig();
        const session = open();
        Object.assign(next, { waits, works });
        for (let polls = 0; polls < 5; polls++) {
            expect(session?.poll()?.locationId).toBe('here');
        }
        expect(session?.switchedOff?.()).toBeNull();
        expect(told).toEqual([]);
        expect(lines.join()).not.toMatch(/interrupted|off until/);
    });

    it('REPORTS-63: one that works for longer is stopped and switched off, however little it waited', () => {
        const { next, lines, open } = rig();
        const session = open();
        next.works = pollMs + 1;
        expect(session?.poll()).toBeNull();
        expect(session?.switchedOff?.()).not.toBeNull();
        expect(lines.join()).toContain('poll: interrupted');
    });

    it('REPORTS-63: one that hangs without working is stopped by the clock on the wall', () => {
        const { clock, next, lines, open } = rig();
        const session = open();
        const before = clock.now;
        next.hangs = true;
        expect(session?.poll()).toBeNull();
        expect(clock.now - before).toBeGreaterThan(pollWallMs);
        expect(clock.now - before).toBeLessThan(pollWallMs + 10);
        expect(clock.worked).toBe(0);
        expect(lines.join()).toContain('poll: interrupted');
    });

    it('REPORTS-63: on the real clocks, a poll that stands still for twice its work gives its state', () => {
        const sandbox = new PluginSandbox(engine, code, 'demo', { log: () => undefined });
        const memory: GameMemory = {
            buildId: 'abc',
            commandLine: [],
            moduleBase: 0n,
            read: () => null,
            isValidRange: () => true,
            refreshMappings: () => {},
            resolveSymbol: () => {
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2 * pollMs);
                return 0n;
            },
        };
        const session = sandbox.module(sandbox.describe()).sources[0]?.createSession(memory);
        expect(session?.poll()?.locationId).toBe('here');
        expect(engineStopped(engine)).toBe(false);
    });
});

describe('REPORTS-64: a late poll now and then', () => {
    it('REPORTS-64: one is recorded and read on at once, and only the next says the reading stopped', () => {
        const { told, source, open, late } = rig();
        const session = late();
        /* asked again before it is opened anew, as a reader does */
        expect(session?.poll()).toBeNull();
        expect(source?.switchedOff?.()).toEqual({ retryInMs: 0 });
        expect(told).toEqual([['over-time', 'poll', true]]);
        expect(open()?.poll()?.locationId).toBe('here');
        const next = late();
        expect(told.slice(1)).toEqual([['over-time', 'poll', false]]);
        expect(source?.switchedOff?.()?.retryInMs).toBe(FIRST_STALL_WAIT_MS);
        /* said once */
        expect(next?.poll()).toBeNull();
        expect(told).toHaveLength(2);
    });

    it('REPORTS-64: one passed over whose game can not be read again after all is told then, once', () => {
        const { clock, told, source, open, late } = rig();
        late();
        expect(told).toEqual([['over-time', 'poll', true]]);
        /* its restart works too long as it loads */
        clock.workStep = SANDBOX_LIMITS.loadMs;
        expect(open()).toBeNull();
        clock.workStep = 0;
        expect(told.slice(1)).toEqual([['over-time', 'poll', false]]);
        expect(open()).toBeNull();
        expect(told).toHaveLength(2);
        clock.now += source?.switchedOff?.()?.retryInMs ?? 0;
        expect(open()?.poll()?.locationId).toBe('here');
        expect(told).toHaveLength(2);
    });
});

describe('REPORTS-65: a poll may work for a second, and no longer', () => {
    it('REPORTS-65: a slow one is in the log, once a minute, and a quick one never', () => {
        const { clock, next, lines, open } = rig();
        const session = open();
        next.works = 900;
        for (let polls = 0; polls < 100; polls++) expect(session?.poll()).not.toBeNull();
        const slow = '[plugins] demo: g: a slow poll: 900 ms of work';
        expect(lines).toEqual([slow, slow]);
        next.works = callMs;
        clock.now += 60_000;
        session?.poll();
        expect(lines).toHaveLength(2);
    });

    it('REPORTS-65: one that its engine could not stop is not let pass either, though it ended by itself', () => {
        const { next, told, open } = rig();
        const session = open();
        /* no loop after it, so the engine never looks at its time */
        Object.assign(next, { works: pollMs + 1, loops: false });
        expect(session?.poll()).toBeNull();
        expect(told).toEqual([['over-time', 'poll', true]]);
        expect(session?.switchedOff?.()).toEqual({ retryInMs: 0 });
    });

    it("REPORTS-63: a pack's views keep their quarter of a second of work", () => {
        const { next, told, open, views } = rig();
        open();
        next.works = callMs;
        expect(views).toThrow(/views returned|not JSON|invalid views/);
        next.works = callMs + 1;
        expect(views).toThrow(/interrupted/);
        expect(told.at(-1)).toEqual(['over-time', 'views', true]);
    });
});
