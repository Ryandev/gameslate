import { loadQuickJs, SANDBOX_LIMITS } from '@mabelguide/sdk/host';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { EngineMemory } from './engineMemory.js';
import { NotYetError, startLiveRun } from './liveRunner.js';

/*
 * The plugin's live code as the page runs it (DEMO-23): the real QuickJS and the SDK's sandbox,
 * a small guest written here, and an engine memory over a heap seeded by the test.
 */

const BUILD = 'c'.repeat(64);
const info = { wasmSha256: BUILD, jsSha256: 'd'.repeat(64), sourceOffer: 'engine/source/' };

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const pack = {
    id: 'doom',
    title: 'Doom',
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

/* the state a guest reads: the heap's byte at 4 as the location */
const STATE = `JSON.stringify({ phase: 'in_stage', provenance: { source: 'ram', asOf: 0 },
        locationId: 'map' + new Uint8Array(__gsHost.read(h, '4', 1))[0], position: null,
        inventory: [], objectives: {}, flags: {} })`;

/* a guest that reads the heap's byte at 4 as the location, and answers its views as `views` says */
function guest(opts: { build?: string; session?: boolean; poll?: string; views?: string } = {}) {
    const description = {
        id: 'idtech1',
        packs: [pack],
        sources: [
            {
                gameId: 'doom',
                stateSchemaVersion: 1,
                capabilities: ['location'],
                supportedBuildIds: [[opts.build ?? BUILD, { region: 'any' }]],
                executableHints: ['doom'],
            },
        ],
    };
    return `
        globalThis.__gs = {
            describe: () => ${JSON.stringify(JSON.stringify(description))},
            createSession: () => ${opts.session === false ? 'false' : 'true'},
            poll: h => { ${opts.poll ?? `return ${STATE};`} },
            closeSession: () => undefined,
            views: () => ${opts.views ?? `JSON.stringify({ facts: ['ok'], statusStrip: null, timelines: [] })`},
        };
    `;
}

const heap = () => {
    const ram = new Uint8Array(64);
    ram[4] = 7;
    return new EngineMemory(() => ram, info, { P_MobjThinker: 3 });
};
const start = (code: string, memory = heap(), now?: () => number) =>
    startLiveRun({ quickJs, code, memory, log: () => undefined, ...(now ? { now } : {}) });

describe('the plugin reading the engine', () => {
    it("DEMO-23: a plugin that reads this build polls a state read from the engine's memory, and its views", () => {
        const run = start(guest());
        const reading = run.poll();
        expect(reading?.state.locationId).toBe('map7');
        expect(reading?.views?.facts).toEqual(['ok']);
        expect(run.takeProblem()).toBeNull();
        run.dispose();
    });

    it('DEMO-23: a plugin for another build of the engine is refused, with the reason', () => {
        expect(() => start(guest({ build: 'e'.repeat(64) }))).toThrow(
            /does not read this engine build/,
        );
    });

    it('DEMO-23: a plugin that cannot start yet (the engine has not set up what it reads) is the retryable kind of failure', () => {
        expect(() => start(guest({ session: false }))).toThrow(NotYetError);
    });

    it('DEMO-23: a poll that fails is reported as a problem, not left as a quiet "no reading"', () => {
        const run = start(guest({ poll: `throw new Error('boom');` }));
        expect(run.poll()).toBeNull();
        expect(run.takeProblem()).toMatch(/^threw/);
        expect(run.takeProblem()).toBeNull();
        run.dispose();
    });

    it('DEMO-23: views that cannot be read keep the state and are reported, not thrown', () => {
        const run = start(guest({ views: `'not json'` }));
        const reading = run.poll();
        expect(reading?.state.locationId).toBe('map7');
        expect(reading?.views).toBeNull();
        expect(run.takeProblem()).toMatch(/^views:/);
        run.dispose();
    });
});

it('DEMO-79: a reading slower than the PC would allow is a reading like any other', () => {
    /* the sandbox asks the clock now and again while a loop runs: each time costs 100 ms here */
    const clock = { ms: 0, step: 0 };
    const run = startLiveRun({
        quickJs,
        code: guest({ poll: `for (let i = 0; i < 60000; i++) {} return ${STATE};` }),
        memory: heap(),
        log: () => undefined,
        now: () => (clock.ms += clock.step),
    });
    clock.step = 100;
    const before = clock.ms;
    expect(run.poll()?.state.locationId).toBe('map7');
    expect(clock.ms - before).toBeGreaterThan(SANDBOX_LIMITS.callMs * 2);
    expect(run.takeProblem()).toBeNull();
    run.dispose();
});

/*
 * A limit broken (DEMO-76), on a clock that ticks 1 ms each time it is asked: a loop runs out of its
 * budget at once, and the waits of the sandbox's own restart budget pass when the test says.
 * The heap's byte at 5 is the busy computer: while it is set, the `busy` call loops.
 */
describe('DEMO-76: the plugin starts afresh after breaking a limit', () => {
    const LATER_MS = 31_000;
    function busyRun(busy: 'poll' | 'views' | 'createSession', stalled = true) {
        const ram = new Uint8Array(64);
        ram.set([7, stalled ? 1 : 0], 4);
        const clock = { ms: 0, step: 1 };
        const loop = (on: string) =>
            `if (${JSON.stringify(on)} === '${busy}' && new Uint8Array(__gsHost.read(h, '5', 1))[0]) for (;;) {}`;
        const run = start(
            `for (let i = 0; i < 300000; i++) {}
            ${guest()}
            let h;
            const base = globalThis.__gs;
            globalThis.__gs = { ...base,
                createSession: (_game, handle) => { h = handle; ${loop('createSession')} return true; },
                poll: handle => { h = handle; ${loop('poll')} return ${STATE}; },
                views: (...args) => { ${loop('views')} return base.views(...args); },
            };`,
            new EngineMemory(() => ram, info, { P_MobjThinker: 3 }),
            () => (clock.ms += clock.step),
        );
        return {
            run,
            clock,
            setBusy: (on: boolean) => void (ram[5] = on ? 1 : 0),
            tick: () => ({ place: run.poll()?.state.locationId ?? null, said: run.takeProblem() }),
        };
    }

    it('DEMO-76: one overrun costs one reading: the next poll reads again, and nothing is said', () => {
        const { run, setBusy, tick } = busyRun('poll');
        expect(tick()).toEqual({ place: null, said: null });
        setBusy(false);
        expect(tick()).toEqual({ place: 'map7', said: null });
        expect(tick()).toEqual({ place: 'map7', said: null });
        run.dispose();
    });

    it('DEMO-76: a second overrun is said, waits out the restart budget, then reads again', () => {
        const { run, clock, setBusy, tick } = busyRun('poll');
        tick();
        expect(tick()).toEqual({ place: null, said: expect.stringMatching(/^over-time/) });
        setBusy(false);
        expect(tick().place).toBeNull();
        clock.ms += LATER_MS;
        expect(tick()).toEqual({ place: 'map7', said: null });
        run.dispose();
    });

    it('DEMO-76: a plugin that always overruns is said and never reads, however long it is asked', () => {
        const { run, clock, tick } = busyRun('poll');
        const seen = Array.from({ length: 200 }, () => {
            clock.ms += LATER_MS;
            return tick();
        });
        expect(seen[1]?.said).toMatch(/^over-time/);
        expect(seen.every(s => s.place === null)).toBe(true);
        /* and it is asked to run only as often as the budget lets it: 200 polls over 100 minutes */
        expect(seen.filter(s => s.said !== null).length).toBeLessThan(20);
        run.dispose();
    });

    it('DEMO-76: views that overrun start it afresh too', () => {
        const { run, setBusy, tick } = busyRun('views');
        expect(tick().said).toBeNull();
        setBusy(false);
        expect(tick()).toEqual({ place: 'map7', said: null });
        run.dispose();
    });

    it('DEMO-76: a fresh runtime that overruns as it loads leaves the first limit said, until one loads', () => {
        const { run, clock, setBusy, tick } = busyRun('poll');
        expect(tick().said).toBeNull();
        setBusy(false);
        /* just past the load's time (`SANDBOX_LIMITS.loadMs`): further past would be a runaway's, whose restart comes at once */
        clock.step = 500;
        expect(tick()).toEqual({ place: null, said: expect.stringMatching(/^over-time/) });
        clock.step = 1;
        clock.ms += LATER_MS;
        expect(tick()).toEqual({ place: 'map7', said: null });
        run.dispose();
    });

    it('DEMO-76: a start over the engine that overruns is a start to try again, and said if it does again', () => {
        const once = busyRun('createSession');
        once.setBusy(false);
        expect(once.tick()).toEqual({ place: 'map7', said: null });
        once.run.dispose();
        const always = busyRun('createSession');
        const said = [always.tick(), always.tick()].map(t => t.said);
        expect(said.filter(s => s !== null)).toHaveLength(1);
        always.run.dispose();
    });
});
