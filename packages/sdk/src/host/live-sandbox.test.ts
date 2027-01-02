import { Bytes, type GameState } from '../index.js';
import type { GameMemory } from '../plugin/index.js';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNREAD_POSITION_LOG } from '../plugin/index.js';
import { loadQuickJs, PluginSandbox, SANDBOX_LIMITS } from './live-sandbox.js';
import { engineStopped } from './load-watch.js';
import { roomyClock } from './testing/roomy-clock.js';
import { stillClock } from './testing/still-clock.js';

/*
 * The sandbox host against hand-written guest scripts: the protocol, what a plugin can't reach,
 * and the limits. (tests/sandbox-plugins.test.ts runs the real plugin bundles.)
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});
/* an engine stopped from outside runs nothing again: one test's would fail every test after it */
beforeEach(async () => {
    if (engineStopped(quickJs)) quickJs = await loadQuickJs();
});

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
};

const description = {
    id: 'demo',
    packs: [],
    sources: [
        {
            gameId: 'g',
            stateSchemaVersion: 2,
            capabilities: ['location'],
            supportedBuildIds: [['abc', { region: 'any' }]],
            executableHints: ['game'],
        },
    ],
};

/* A guest whose poll runs `pollBody` (with `mem` the session's memory info and `h` its handle). */
function guest(pollBody: string, extra = ''): string {
    return `
        ${extra}
        const sessions = {};
        globalThis.__gs = {
            describe: () => ${JSON.stringify(JSON.stringify(description))},
            createSession: (gameId, h, info) => { sessions[h] = JSON.parse(info); return true; },
            poll: h => { const mem = sessions[h]; ${pollBody} },
            closeSession: h => { delete sessions[h]; },
            views: () => JSON.stringify({ facts: [], statusStrip: null, timelines: [] }),
        };
    `;
}

const memory = (over: Partial<GameMemory> = {}): GameMemory => ({
    buildId: 'abc',
    commandLine: ['game', '-x'],
    moduleBase: 0x400000n,
    read: (address, length) =>
        new Bytes(Uint8Array.from({ length }, (_, i) => Number((address + BigInt(i)) & 0xffn))),
    isValidRange: () => true,
    resolveSymbol: name => (name === 'players' ? 0x1234n : null),
    refreshMappings: () => undefined,
    ...over,
});

/* a memory that counts its reads, to tell whether the plugin ran at all */
function countingMemory() {
    let reads = 0;
    const base = memory();
    const mem = memory({
        read: (address, length) => {
            reads += 1;
            return base.read(address, length);
        },
    });
    return { mem, count: () => reads };
}

/* `now` is the still clock unless a test gives its own; null leaves the sandbox its own (real)
 * clock, for a test of that clock or a guest that only a limit ends (still-clock.ts) */
function poll(code: string, mem = memory(), now: (() => number) | null = stillClock) {
    const lines: string[] = [];
    const sandbox = new PluginSandbox(quickJs, code, 'demo', {
        log: l => lines.push(l),
        ...(now ? { now } : {}),
    });
    const [source] = sandbox.module(sandbox.describe()).sources;
    const session = source?.createSession(mem);
    return { state: session?.poll(), lines, session, sandbox };
}

const stateWith = (expr: string) =>
    `return JSON.stringify({ ...${JSON.stringify(state)}, locationId: String(${expr}) });`;

describe('PluginSandbox', () => {
    /* the AI's facts must name missions as the app does: the labels cross into the sandbox */
    it("passes the game's mission labels to the pack's views, calling again when they change", () => {
        const pack = {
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
        const code = `
            let calls = 0;
            globalThis.__gs = {
                describe: () => ${JSON.stringify(JSON.stringify({ ...description, packs: [pack] }))},
                createSession: () => false,
                poll: () => null,
                closeSession: () => undefined,
                views: (gameId, state, labels, names) => JSON.stringify({
                    facts: [String(++calls), labels, names],
                    statusStrip: null,
                    timelines: [],
                }),
            };
        `;
        const sandbox = new PluginSandbox(quickJs, code, 'demo', { log: () => undefined });
        const [sandboxed] = sandbox.module(sandbox.describe()).packs;
        const context = (labels: Record<string, string>, names: Record<string, string> = {}) => ({
            missionLabels: labels,
            locationNames: names,
            locationName: () => undefined,
            missionTitle: () => '',
            stepText: () => '',
        });
        const facts = (labels: Record<string, string>, names: Record<string, string> = {}) =>
            sandboxed?.describeState?.(state, context(labels, names));
        expect(facts({ m: 'One' })).toEqual(['1', '{"m":"One"}', '{}']);
        expect(facts({ m: 'One' })).toEqual(['1', '{"m":"One"}', '{}']);
        expect(facts({ m: 'Two' })).toEqual(['2', '{"m":"Two"}', '{}']);
        /* MISSIONS-32: the location names cross too, and a change of them calls again */
        expect(facts({ m: 'Two' }, { map07: 'Central' })).toEqual([
            '3',
            '{"m":"Two"}',
            '{"map07":"Central"}',
        ]);
        expect(facts({ m: 'Two' }, { map07: 'Central' })?.[0]).toBe('3');

        /* the names are serialized once per object, not on every call: a poll's new state calls
         * the views again with the same names the daemon cached */
        let serialized = 0;
        const counted = new Proxy(
            { map08: 'Tricks' },
            {
                ownKeys(target) {
                    serialized++;
                    return Reflect.ownKeys(target);
                },
            },
        );
        const sameNames = () =>
            sandboxed?.describeState?.({ ...state }, context({ m: 'Two' }, counted));
        expect(sameNames()?.[2]).toBe('{"map08":"Tricks"}');
        sameNames();
        sameNames();
        expect(serialized).toBe(1);
    });

    /* what direct attach fills from its own read while an older wrapper omits it */
    it('passes on what a source says an older wrapper may omit', () => {
        const wrapperMayOmit = { counters: ['clock'], flagSets: ['owls'], flagSetPrefixes: ['c:'] };
        const [only] = description.sources;
        const described = { ...description, sources: [{ ...only, wrapperMayOmit }] };
        const code = guest('return null;').replace(
            JSON.stringify(JSON.stringify(description)),
            JSON.stringify(JSON.stringify(described)),
        );
        const sandbox = new PluginSandbox(quickJs, code, 'demo', { log: () => {} });
        const [source] = sandbox.module(sandbox.describe()).sources;
        expect(source?.wrapperMayOmit).toEqual(wrapperMayOmit);
    });

    it('describes the plugin, and polls a state through its memory capability', () => {
        const code = guest(
            stateWith(
                '[new Uint8Array(__gsHost.read(h, "4096", 2)).join(","), __gsHost.resolveSymbol(h, "players"), mem.moduleBase, mem.commandLine.length].join("|")',
            ),
        );
        const { state: got, sandbox } = poll(code);
        expect(got?.locationId).toBe('0,1|4660|4194304|2');
        const [source] = sandbox.module(sandbox.describe()).sources;
        expect(source?.supportedBuildIds.get('abc')).toEqual({ region: 'any' });
    });

    /* PsxMemory hands out Bytes over the reader's Buffer, which Node carves from a shared 8 KB
     * pool at an offset: the guest must get the read's bytes, not the pool's first ones (every
     * PlayStation game read as still booting, 2026-12-12) */
    it('passes a read over a Buffer view to the guest as just its bytes', () => {
        /* as Buffer.allocUnsafe gives it: 4 bytes 8 into a larger allocation */
        const view = Buffer.from(new ArrayBuffer(16), 8, 4);
        view.writeUInt32LE(6);
        const mem = memory({ read: () => new Bytes(view) });
        const code = guest(stateWith('new Uint8Array(__gsHost.read(h, "4096", 4)).join(",")'));
        expect(poll(code, mem).state?.locationId).toBe('6,0,0,0');
    });

    it.each([
        ['call', '"m.wasm", "add", 40, 2'],
        ['read', '"m.wasm", 0, 1'],
        ['write', '"m.wasm", 0, new ArrayBuffer(1)'],
        ['memoryBytes', '"m.wasm"'],
    ])('PLUGINLOAD-36: runs no WebAssembly module (%s), and says what to do', (way, args) => {
        const { state, lines } = poll(guest(stateWith(`__gsWasm.${way}(${args})`)));
        expect(state).toBeNull();
        expect(lines.join('\n')).toContain(
            'live code runs no WebAssembly module: call it in the asset code',
        );
    });

    it.each([
        ['require', 'typeof require'],
        ['process', 'typeof process'],
        ['fetch', 'typeof fetch'],
        ['the std and os modules', 'typeof std + typeof os'],
        ['process via the Function constructor', 'Function("return typeof process")()'],
    ])('gives the plugin no %s', (_what, expr) => {
        expect(poll(guest(stateWith(expr))).state?.locationId).toMatch(/^(undefined)+$/);
    });

    it('has no module loader for import()', () => {
        const code = guest(
            stateWith('loaded'),
            'let loaded = "none"; import("fs").then(() => { loaded = "fs"; }, () => { loaded = "refused"; });',
        );
        expect(poll(code).state?.locationId).not.toBe('fs');
    });

    it('refuses a memory read over the size limit', () => {
        const code = guest(
            `__gsHost.read(h, "0", ${SANDBOX_LIMITS.maxReadBytes + 1}); ${stateWith('"read"')}`,
        );
        const { state: got, lines } = poll(code);
        expect(got).toBeNull();
        expect(lines.join('\n')).toMatch(/over the limit/);
    });

    /* the daemon's path: no clock given, so the budget is kept by performance.now. No time bound: load
     * can stretch the stop, not prevent it. The loop grows an array slowly, so a guest the clock
     * fails to stop ends at the memory cap seconds later and fails here, not hanging the run
     * (vitest can't time out a synchronous test). */
    it('stops an endless loop by the real clock when none is given', async () => {
        const code = guest(
            `if (mem.loop) { const a = []; for (;;) { for (let i = 0; i < 20; i++) {} a.push(0); } } mem.loop = true; ${stateWith('"ok"')}`,
        );
        const { state: first, session, lines } = poll(code, memory(), null);
        expect(first?.locationId).toBe('ok');
        /* asked again until its rest is over, when a loaded machine made the first one slow (REPORTS-65) */
        await vi.waitFor(() => expect(session?.poll()).toBeNull(), { timeout: 30_000 });
        expect(lines.join('\n')).toMatch(/off until restart: .*interrupted/i);
    });

    /* Tests about other things load plugins on a slowed clock (testing/roomy-clock.ts); the
     * load budget itself is held here, on a clock that moves a millisecond a reading. */
    it('stops a plugin whose loading runs past its load budget', () => {
        let clock = 0;
        const load = () =>
            new PluginSandbox(quickJs, 'for (;;) {}', 'demo', {
                log: () => {},
                now: () => ++clock,
            });
        expect(load).toThrow(/^demo: loading: interrupted$/);
        expect(clock).toBeGreaterThan(SANDBOX_LIMITS.loadMs);
        expect(clock).toBeLessThan(SANDBOX_LIMITS.loadMs + 10);
    });

    /* A load "interrupted" in a full check whose test took 1049 ms against a 3000 ms budget
     * (2026-12-06): WSL had stepped the wall clock. The daemon's budgets must not see that. */
    it('keeps its budgets on a clock the wall clock stepping does not move', () => {
        let wall = Date.now();
        const step = vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        try {
            const { state: got, session, lines } = poll(guest(stateWith('"ok"')), memory(), null);
            expect(got?.locationId).toBe('ok');
            expect(session?.poll()?.locationId).toBe('ok');
            expect(lines.join('\n')).not.toMatch(/interrupted|took/i);
        } finally {
            step.mockRestore();
        }
    });

    it('stops an endless loop at its time budget, then switches the plugin off', () => {
        const code = guest(
            `__gsHost.read(h, "0", 1); if (mem.loop) { for (;;) {} } mem.loop = true; ${stateWith('"ok"')}`,
        );
        const reads = countingMemory();
        /* a clock that moves a millisecond each time it's read, so the budget is spent by the
         * sandbox's own checks and machine load can't stretch it (1963 ms against a 1000 ms
         * wall-clock bound in a loaded full check, 2026-12-06) */
        let clock = 0;
        const sessionState = poll(code, reads.mem, () => ++clock);
        expect(sessionState.state?.locationId).toBe('ok');
        const started = clock;
        expect(sessionState.session?.poll()).toBeNull();
        expect(sessionState.lines.join('\n')).toMatch(/interrupted/i);
        /* stopped once its clock passed the budget: not before, and not by the overrun check */
        expect(clock - started).toBeGreaterThan(SANDBOX_LIMITS.pollMs);
        expect(clock - started).toBeLessThan(SANDBOX_LIMITS.pollMs + 20);
        /* a third poll doesn't run the plugin at all: it makes no read. A wall-clock bound failed
         * under load (31 ms against 20 in a full check, 2026-12-06), so count instead. */
        const before = reads.count();
        expect(sessionState.session?.poll()).toBeNull();
        expect(reads.count()).toBe(before);
        expect(sessionState.lines.join('\n')).toMatch(/off until restart/);
    });

    /* a source whose poll stalls, throws or reads as `mode` says, on a clock that moves a
     * millisecond a read, so each stall ends at its budget whatever the machine's load */
    function stalling(start = '', load = '') {
        const clock = { ms: 0, step: 1 };
        const control = { mode: 'ok', lateMs: 0 };
        const lines: string[] = [];
        const problems: string[] = [];
        const code = guest(
            `const m = __gsHost.resolveSymbol(h, 'mode');
             if (m === '1') for (;;) {}
             if (m === '2') throw new Error('one bad read');
             if (m === '3') for (let i = 0; i < 300_000; i++);
             ${stateWith('"ok"')}`,
            load,
        ).replace('createSession: (gameId, h, info) => {', `$& ${start}`);
        const sandbox = new PluginSandbox(quickJs, code, 'demo', {
            log: l => lines.push(l),
            now: () => (clock.ms += clock.step),
            onProblem: p => problems.push(p.kind),
        });
        const mem = memory({
            resolveSymbol: () => {
                if (control.mode === 'late') {
                    clock.ms += control.lateMs;
                    return 3n;
                }
                return control.mode === 'stall' ? 1n : control.mode === 'throw' ? 2n : 0n;
            },
        });
        const [source] = sandbox.module(sandbox.describe()).sources;
        const open = () => source?.createSession(mem) ?? null;
        return { clock, control, lines, problems, source, open };
    }

    /* Live, 2026-11-30: one stalled poll on a loaded machine switched a plugin off until the
     * daemon restarted. The next session gets a fresh runtime. */
    it('REPORTS-53, 55: a stalled poll says its session is dead, and the next session reads again', () => {
        const { control, open, source } = stalling();
        const read = (session: ReturnType<typeof open>) => session?.poll()?.locationId;
        const off = (of: ReturnType<typeof open> | typeof source) => of?.switchedOff?.();
        const first = open();
        expect(read(first)).toBe('ok');
        expect([off(first), off(source)]).toEqual([null, null]);
        control.mode = 'stall';
        expect(read(first)).toBeUndefined();
        expect([off(first), off(source)]).toEqual([{ retryInMs: 0 }, { retryInMs: 0 }]);
        control.mode = 'ok';
        const second = open();
        expect(read(second)).toBe('ok');
        expect([off(second), off(source)]).toEqual([null, null]);
        /* the old one stays dead, and says a new session may be had now */
        expect(read(first)).toBeUndefined();
        expect(off(first)).toEqual({ retryInMs: 0 });
    });

    it('REPORTS-55: a plugin that stalls again waits 30 s for its next session, saying nothing meanwhile', () => {
        const { clock, control, lines, open } = stalling();
        control.mode = 'stall';
        open()?.poll();
        const second = open();
        second?.poll();
        const wait = second?.switchedOff?.()?.retryInMs ?? 0;
        expect(wait).toBeGreaterThan(29_000);
        expect(wait).toBeLessThanOrEqual(30_000);
        control.mode = 'ok';
        const said = lines.length;
        expect(open()).toBeNull();
        clock.ms += wait - 100;
        expect(open()).toBeNull();
        clock.ms += 100;
        expect(open()?.poll()?.locationId).toBe('ok');
        /* the refused tries said nothing: only the restart is a line */
        expect(lines.slice(said)).toEqual([
            '[plugins] demo: restarted after breaking a sandbox limit',
        ]);
    });

    it.each([
        ['starts the waits over', 'every poll good', -1, 30_000],
        ['leaves the next wait as it was', 'one poll thrown halfway', 60, 240_000],
    ])('REPORTS-55: two minutes of reading %s with %s', (_what, _how, throwAt, next) => {
        const { clock, control, open } = stalling();
        const waitOf = (session: ReturnType<typeof open>): number =>
            session?.switchedOff?.()?.retryInMs ?? 0;
        /* four stalls, each waited out: the next wait is 4 minutes */
        for (let stall = 0; stall < 4; stall++) {
            control.mode = 'stall';
            const session = open();
            session?.poll();
            clock.ms += waitOf(session);
        }
        const session = open();
        for (let second = 0; second <= 121; second++) {
            control.mode = second === throwAt ? 'throw' : 'ok';
            expect(session?.poll()?.locationId).toBe(second === throwAt ? undefined : 'ok');
            clock.ms += 1000;
        }
        control.mode = 'stall';
        session?.poll();
        const wait = waitOf(session);
        expect(wait).toBeGreaterThan(next - 1000);
        expect(wait).toBeLessThanOrEqual(next);
    });

    it('REPORTS-54: a dead session polled on and closed logs nothing and records nothing', () => {
        const { control, lines, problems, open } = stalling();
        const session = open();
        control.mode = 'stall';
        session?.poll();
        expect(problems).toEqual(['over-time']);
        const said = lines.length;
        for (let i = 0; i < 5; i++) expect(session?.poll()).toBeNull();
        session?.close();
        expect(lines).toHaveLength(said);
        expect(problems).toEqual(['over-time']);
    });

    it('REPORTS-53: a poll that only throws leaves its session alive', () => {
        const { control, open } = stalling();
        const session = open();
        control.mode = 'throw';
        expect(session?.poll()).toBeNull();
        expect(session?.switchedOff?.()).toBeNull();
        control.mode = 'ok';
        expect(session?.poll()?.locationId).toBe('ok');
    });

    /* a plugin whose views stall while `stall` is set, with a session on the same runtime */
    function stallingViews() {
        const control = { stall: false, ms: 0 };
        const told: Array<[string, string | undefined, string]> = [];
        const pack = {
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
        const code = guest(stateWith('"ok"'))
            .replace(
                JSON.stringify(JSON.stringify(description)),
                JSON.stringify(JSON.stringify({ ...description, packs: [pack] })),
            )
            .replace(
                'views: () =>',
                "views: (g, s) => { if (JSON.parse(s).locationId === 'stall') for (;;) {} return",
            )
            .replace('timelines: [] })', 'timelines: [] }); }');
        const sandbox = new PluginSandbox(quickJs, code, 'demo', {
            log: () => {},
            now: () => ++control.ms,
            onProblem: (p, _said, call) => told.push([p.kind, p.gameId, call]),
        });
        const module = sandbox.module(sandbox.describe());
        const strip = (locationId: string) =>
            module.packs[0]?.describeState?.({ ...state, locationId });
        const open = () => module.sources[0]?.createSession(memory());
        return { control, told, strip, open };
    }

    it('REPORTS-53: views that stall get the same restarts as a poll, with no session asked for', () => {
        const { control, strip } = stallingViews();
        expect(() => strip('stall')).toThrow(/interrupted/);
        expect(strip('here')).toEqual([]);
        expect(() => strip('stall')).toThrow(/interrupted/);
        /* the second stall within the hour waits its 30 s (REPORTS-55) */
        expect(() => strip('there')).toThrow(/switched off/);
        control.ms += 30_000;
        expect(strip('there')).toEqual([]);
    });

    it('REPORTS-53, 64: a session that another call switched off tells of its stopped reading, once, and not while it is read on at once', () => {
        const { told, strip, open } = stallingViews();
        const dead = open();
        expect(() => strip('stall')).toThrow(/interrupted/);
        for (let polls = 0; polls < 3; polls++) expect(dead?.poll()).toBeNull();
        expect(told.splice(0)).toEqual([['over-time', 'g', 'views']]);
        const session = open();
        expect(session?.poll()?.locationId).toBe('ok');
        expect(() => strip('stall')).toThrow(/interrupted/);
        expect(told).toEqual([['over-time', 'g', 'views']]);
        for (let i = 0; i < 3; i++) expect(session?.poll()).toBeNull();
        expect(told.slice(1)).toEqual([['over-time', 'g', 'poll']]);
    });

    it('REPORTS-54: a start that keeps failing is logged once', () => {
        const { lines, open } = stalling(`throw new Error('not ready');`);
        for (let i = 0; i < 3; i++) expect(open()).toBeNull();
        expect(lines.filter(l => /failed to start/.test(l))).toHaveLength(1);
    });

    /* polls a stalled runtime that ends after `lateMs` more on the clock */
    function stallFor(run: ReturnType<typeof stalling>, lateMs: number) {
        const session = run.open();
        run.control.mode = 'late';
        run.control.lateMs = lateMs;
        expect(session?.poll()).toBeNull();
        run.control.mode = 'ok';
        return session?.switchedOff?.()?.retryInMs ?? -1;
    }

    it('REPORTS-55: the wait counts from when the plugin was switched off, though the stall itself outlasted it', () => {
        const run = stalling();
        expect(stallFor(run, 1000)).toBe(0);
        const opened = run.open();
        /* 31 s of good reads, then a stall: from the last restart, its 30 s would be over */
        run.clock.ms += 31_000;
        expect(opened?.poll()?.locationId).toBe('ok');
        run.control.mode = 'late';
        opened?.poll();
        const wait = opened?.switchedOff?.()?.retryInMs ?? 0;
        expect(wait).toBeGreaterThan(29_900);
        expect(wait).toBeLessThanOrEqual(30_000);
    });

    it.each([
        ['an overrun of a slow PC', 1100, 8],
        ['a call held far over its budget', 40_000, 3],
    ])('REPORTS-55: %s (%i ms) gets %i restarts in the hour', (_what, lateMs, restarts) => {
        const run = stalling();
        stallFor(run, lateMs);
        const from = run.clock.ms;
        for (let minute = 0; minute < 59; minute += 0.25) {
            run.clock.ms = Math.max(run.clock.ms, from + minute * 60_000);
            if (run.source?.switchedOff?.()?.retryInMs === 0) stallFor(run, lateMs);
        }
        expect(run.lines.filter(l => /: restarted/.test(l))).toHaveLength(restarts);
    });

    it('REPORTS-55: a restart whose load runs over its budget is a stall of its own: the next waits', () => {
        const run = stalling('', 'for (let i = 0; i < 1e6; i++) {}');
        stallFor(run, 1000);
        run.clock.step = 700;
        expect(run.open()).toBeNull();
        run.clock.step = 1;
        expect(run.lines.at(-1)).toMatch(/restart failed: demo: loading: interrupted/);
        const wait = run.source?.switchedOff?.()?.retryInMs ?? 0;
        /* less the clock's own readings since, 700 ms each */
        expect(wait).toBeGreaterThan(27_000);
        expect(wait).toBeLessThanOrEqual(30_000);
        run.clock.ms += wait;
        expect(run.open()?.poll()?.locationId).toBe('ok');
    });

    it('REPORTS-54, 55: a restart whose load fails another way counts as a breach, said in one short line', () => {
        const run = stalling();
        stallFor(run, 1000);
        const loads = vi.spyOn(quickJs, 'newRuntime').mockImplementation(() => {
            throw new Error(`no\nroom ${'x'.repeat(5000)}`);
        });
        try {
            for (let i = 0; i < 10; i++) expect(run.open()).toBeNull();
            /* the stall's own restart, then a breach's three */
            expect(loads).toHaveBeenCalledTimes(4);
        } finally {
            loads.mockRestore();
        }
        expect(run.source?.switchedOff?.()?.retryInMs).toBeGreaterThan(59 * 60_000);
        const said = run.lines.at(-1) ?? '';
        expect(said).toMatch(/restart failed: no room x+$/);
        expect(said.length).toBeLessThan(600);
    });

    it('REPORTS-54: what a plugin says as it fails to start is one short line', () => {
        const { lines, open } = stalling(
            `throw new Error('no\\n[fake] line ' + 'x'.repeat(5000));`,
        );
        expect(open()).toBeNull();
        const said = lines.find(l => /failed to start/.test(l)) ?? '';
        expect(said).toContain('no [fake] line');
        expect(said).not.toContain('\n');
        expect(said.length).toBeLessThan(600);
    });

    /* The limit (32 MB) is what stops a bomb, so each one is sized to pass it with little to spare:
     * 160 KB arrays reach it in about 0.3 s. Arrays of 1e5 elements took 2.5 s on an idle machine
     * and past 60 s under load (#103). The timeout is room for a loaded machine, not a budget
     * under test, and the clock is a roomy one: on the real one a loaded machine's bomb ran past
     * the call's time before it filled the memory (2027-01-02). */
    const MEMORY_BOMB_TIMEOUT_MS = 60_000;
    it.each([
        ['many small objects', 'const a = []; for (;;) a.push({ n: a.length });'],
        ['doubling strings', 'let s = "x"; for (;;) s += s;'],
        ['big native arrays', 'const a = []; for (;;) a.push(new Array(1e4).fill(1));'],
    ])(
        'stops a memory bomb (%s) and switches the plugin off',
        (_kind, body) => {
            const reads = countingMemory();
            const {
                state: got,
                lines,
                session,
            } = poll(guest(`__gsHost.read(h, "0", 1); ${body}`), reads.mem, roomyClock);
            expect(got).toBeNull();
            expect(lines.join('\n')).toMatch(/out of memory|interrupted/i);
            expect(reads.count()).toBe(1);
            expect(session?.poll()).toBeNull();
            expect(reads.count()).toBe(1);
        },
        MEMORY_BOMB_TIMEOUT_MS,
    );

    /* MAP-11: a plugin built before sdk 0.4.5 sends a NaN position as null coordinates */
    it('MAP-11: takes a position with a null coordinate as no position, keeping the rest of the reading', () => {
        const at = (x: string) =>
            JSON.stringify({
                ...state,
                counters: { hearts: 3 },
                position: { x: 1, y: 2, z: 3, headingDeg: 0 },
            }).replace('"x":1', `"x":${x}`);
        /* polls: unread, unread, read, unread: said once, the others being the same line as the
         * session's last */
        const replies = [at('null'), at('null'), at('5'), at('null')];
        const code = guest(
            `globalThis.n = (globalThis.n ?? -1) + 1; return ${JSON.stringify(replies)}[globalThis.n];`,
        );
        const lines: string[] = [];
        const sandbox = new PluginSandbox(quickJs, code, 'demo', {
            log: l => lines.push(l),
            now: stillClock,
        });
        const session = sandbox.module(sandbox.describe()).sources[0]?.createSession(memory());
        const got = replies.map(() => session?.poll());
        expect(got.map(s => s?.position?.x ?? null)).toEqual([null, null, 5, null]);
        expect(got.map(s => s?.counters)).toEqual(Array(4).fill({ hearts: 3 }));
        expect(lines).toEqual([`[plugins] demo: g: ${UNREAD_POSITION_LOG}`]);
    });

    it("MAP-11: still drops a state whose actor's coordinate is null", () => {
        const withActor = (x: number | null) =>
            JSON.stringify({ ...state, enemies: [{ id: 'e', label: 'Keese', x, y: 0, z: 0 }] });
        expect(poll(guest(`return ${JSON.stringify(withActor(0))};`)).state?.enemies).toHaveLength(
            1,
        );
        expect(poll(guest(`return ${JSON.stringify(withActor(null))};`)).state).toBeNull();
    });

    it("COOP-02: a partner's name, team or room never leaves the sandbox", () => {
        const reply = JSON.stringify({
            ...state,
            partners: [{ player: 2, locationId: 'woods', name: 'Saria', teamId: 'secret-room' }],
        });
        const got = poll(guest(`return ${JSON.stringify(reply)};`)).state;
        expect(got?.partners).toEqual([{ player: 2, locationId: 'woods' }]);
        expect(JSON.stringify(got)).not.toMatch(/Saria|secret-room/);
    });

    it("drops a state that doesn't match the schema", () => {
        const { state: got, lines } = poll(guest('return JSON.stringify({ phase: "dancing" });'));
        expect(got).toBeNull();
        expect(lines.join('\n')).toMatch(/invalid state/);
    });

    it("drops a state listing an item both as held and as not read, and keeps one that doesn't", () => {
        const reply = (unread: string[]) =>
            guest(
                `return ${JSON.stringify(JSON.stringify({ ...state, inventory: ['bow'], inventoryUnread: unread }))};`,
            );
        expect(poll(reply(['light_arrows'])).state?.inventoryUnread).toEqual(['light_arrows']);
        const { state: got, lines } = poll(reply(['bow']));
        expect(got).toBeNull();
        expect(lines.join('\n')).toMatch(
            /invalid state \(inventoryUnread: "bow" is also in inventory\)/,
        );
    });

    it('rejects code that never exposes itself to the core', () => {
        expect(() => new PluginSandbox(quickJs, '1 + 1', 'demo', { log: () => {} })).toThrow(
            /didn't expose itself/,
        );
    });

    it('refuses a description that fails its schema', () => {
        const sandbox = new PluginSandbox(
            quickJs,
            'globalThis.__gs = { describe: () => "{\\"id\\": 3}" };',
            'demo',
            { log: () => {} },
        );
        expect(() => sandbox.describe()).toThrow();
    });

    /* Issue #14: signature scans go through the core, which checks the guest's signature first. */
    describe('signature scans', () => {
        it('returns the address the core found', () => {
            const seen: unknown[] = [];
            const mem = memory({
                scan: sig => {
                    seen.push(sig);
                    return 0x7ff612345678n;
                },
            });
            const { state: s } = poll(
                guestScan('{"pattern":"48 8B 05 ?? ?? ?? ??","offset":3,"kind":"rip32"}'),
                mem,
            );
            expect(s?.locationId).toBe(String(0x7ff612345678n));
            expect(seen).toEqual([
                { pattern: '48 8B 05 ?? ?? ?? ??', offset: 3, kind: 'rip32', instructionEnd: 0 },
            ]);
        });

        it('refuses a malformed signature before scanning anything', () => {
            let scanned = false;
            const mem = memory({ scan: () => ((scanned = true), 1n) });
            const { state: s } = poll(guestScan('{"pattern":"?? 8B","kind":"match"}'), mem);
            expect(s?.locationId).toMatch(/^refused/);
            expect(scanned).toBe(false);
        });

        it('says so when the memory has no scan (an emulator)', () => {
            const { state: s } = poll(guestScan('{"pattern":"48","kind":"match"}'), memory());
            expect(s?.locationId).toMatch(/not available/);
        });
    });

    it('forwards guest debug logs to the core log, suppressing consecutive duplicates and clamping length', () => {
        const code = guest(
            `__gsHost.log(h, mem.msg || "mode=0xff"); __gsHost.log(h, mem.msg || "mode=0xff"); ${stateWith('"ok"')}`,
        );
        const { lines, session } = poll(code);
        session?.poll();
        expect(lines).toEqual(['[plugins] demo: g: mode=0xff']);
        const long = poll(guest(`__gsHost.log(h, "x".repeat(800)); ${stateWith('"ok"')}`));
        expect(long.lines[0]?.length).toBeLessThanOrEqual(530);
    });
});

/* A guest whose poll reports what a scan returned (or why it was refused) as its location. */
function guestScan(sigJson: string): string {
    return guest(
        stateWith(
            `(() => { try { return __gsHost.scan(h, ${JSON.stringify(sigJson)}); } catch (e) { return 'refused: ' + e.message; } })()`,
        ),
    );
}

/* REPORTS-57: a call's budget by what it did, on a clock the test holds. `take(ms)` arms it: the
 * budget starts at the next reading, and every reading after that is `ms` later, so the call
 * "took" `ms` however many times the sandbox looks at the clock. */
function heldClock() {
    let taken: number | null = null;
    let first = true;
    return {
        now: (): number => {
            if (taken === null) return 0;
            if (first) {
                first = false;
                return 0;
            }
            return taken;
        },
        take: (ms: number): void => {
            taken = ms;
            first = true;
        },
    };
}

describe("the time budget of a plugin's describe (REPORTS-57)", () => {
    const load = (code: string, now: () => number) => {
        const lines: string[] = [];
        const problems: string[] = [];
        const sandbox = new PluginSandbox(quickJs, code, 'demo', {
            log: l => lines.push(l),
            now,
            onProblem: p => problems.push(p.kind),
        });
        return { sandbox, lines, problems };
    };

    it('REPORTS-57: loads a plugin whose describe takes 1 s, which stays on', () => {
        const clock = heldClock();
        const { sandbox, lines, problems } = load(guest(stateWith('"ok"')), clock.now);
        clock.take(1000);
        const [source] = sandbox.module(sandbox.describe()).sources;
        expect(source).toBeDefined();
        expect(problems).toEqual([]);
        expect(lines.join('\n')).not.toMatch(/off until restart/);
        expect(source?.switchedOff?.()).toBeNull();
    });

    it('REPORTS-57: stops a describe at the load budget, with the reason it always had', () => {
        let clock = 0;
        const { sandbox, lines } = load(
            `globalThis.__gs = { describe: () => { for (;;) {} } };`,
            () => ++clock,
        );
        const started = clock;
        expect(() => sandbox.describe()).toThrow(/^demo: describe: interrupted$/);
        /* stopped once its clock passed the load's budget: not before, and not by the overrun check */
        expect(clock - started).toBeGreaterThan(SANDBOX_LIMITS.loadMs);
        expect(clock - started).toBeLessThan(SANDBOX_LIMITS.loadMs + 10);
        expect(lines.join('\n')).toMatch(/off until restart: .*interrupted/i);
    });

    it('PLUGINLOAD-34: a step of a load that takes a slow PC 7 s of work still loads the plugin', () => {
        const clock = heldClock();
        const { sandbox, lines, problems } = load(guest(stateWith('"ok"')), clock.now);
        clock.take(7000);
        expect(sandbox.describe().sources).toHaveLength(1);
        expect(lines).toEqual([]);
        expect(problems).toEqual([]);
    });

    it('REPORTS-57: a describe that returns after twice the load budget switches the plugin off', () => {
        const clock = heldClock();
        const { sandbox, lines } = load(guest(stateWith('"ok"')), clock.now);
        clock.take(2 * SANDBOX_LIMITS.loadMs + 1);
        sandbox.describe();
        expect(lines.join('\n')).toMatch(
            /off until restart: describe took \d+ ms of work \(budget 8000 ms\)/,
        );
    });

    it('REPORTS-57: a live poll of twice its second still switches the plugin off', () => {
        let ms = 0;
        const code = guest(`__gsHost.resolveSymbol(h, 'spend'); ${stateWith('"ok"')}`);
        const { sandbox, lines, problems } = load(code, () => ms);
        const [source] = sandbox.module(sandbox.describe()).sources;
        const spend = () => {
            ms += 2 * SANDBOX_LIMITS.pollMs + 1;
            return 0n;
        };
        const session = source?.createSession(memory({ resolveSymbol: spend }));
        session?.poll();
        expect(problems).toContain('over-time');
        expect(lines.join('\n')).toMatch(/off until restart/);
        expect(session?.poll()).toBeNull();
    });
});
