import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Bytes } from '../index.js';
import type { GameMemory } from '../plugin/index.js';
import { loadQuickJs, PluginLimits, PluginSandbox, SANDBOX_LIMITS } from './live-sandbox.js';
import { growModule } from './testing/wasm-modules.js';

/*
 * GAMECODE-18, 20: what a plugin may spend belongs to the plugin, so a sandbox closed and another
 * opened for it renews none of it. One sandbox with its own limits (the one-file plugin) is held by the
 * budget tests of today, unchanged: live-sandbox.test.ts, sandbox-bounds.test.ts,
 * restart-budget.test.ts.
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const base = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'here',
    position: null,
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

const guest = (pollBody: string, createBody = 'return true;', before = '') => `
    ${before}
    const base = ${JSON.stringify(base)};
    globalThis.__gs = {
        describe: () => ${JSON.stringify(JSON.stringify(description))},
        createSession: (gameId, h, info) => { ${createBody} },
        poll: h => { ${pollBody} },
        closeSession: () => undefined,
        views: () => JSON.stringify({ facts: [], statusStrip: null, timelines: [] }),
    };
`;

const memory = (over: Partial<GameMemory> = {}): GameMemory => ({
    buildId: 'abc',
    commandLine: [],
    moduleBase: 0x400000n,
    read: (_address, length) => new Bytes(new Uint8Array(length)),
    isValidRange: () => true,
    resolveSymbol: () => null,
    refreshMappings: () => undefined,
    ...over,
});

interface Opened {
    sandbox: PluginSandbox;
    lines: string[];
    open: () => ReturnType<ReturnType<PluginSandbox['module']>['sources'][0]['createSession']>;
    source: ReturnType<PluginSandbox['module']>['sources'][0];
}

/* a sandbox of one plugin, on the clock it is given, with the limits it is handed */
function sandboxOf(
    code: string,
    opts: {
        limits: PluginLimits;
        now: () => number;
        wasm?: { file: string; bytes: Uint8Array<ArrayBuffer> }[];
        mem?: GameMemory;
        onProblem?: (problem: unknown) => void;
    },
): Opened {
    const { mem = memory(), ...given } = opts;
    const lines: string[] = [];
    const sandbox = new PluginSandbox(quickJs, code, 'demo', {
        log: l => lines.push(l),
        ...given,
    });
    const [source] = sandbox.module(sandbox.describe()).sources;
    if (!source) throw new Error('the guest describes no source');
    return { sandbox, lines, source, open: () => source.createSession(mem) };
}

describe('PluginLimits', () => {
    const READ_BYTES = 4 * 1024 * 1024;
    const readsInBudget = SANDBOX_LIMITS.readBytesPerSecond / READ_BYTES;
    /* `reads` reads of 4 MB, the error caught as a plugin might, then a state */
    const reader = (reads: number) =>
        guest(
            `try { for (let i = 0; i < ${reads}; i++) __gsHost.read(h, "0", ${READ_BYTES}); } catch (e) {}
             return JSON.stringify(base);`,
        );

    it('GAMECODE-18: a sandbox closed and another opened for the plugin does not renew its read budget', () => {
        const limits = new PluginLimits();
        let clock = 0;
        const now = () => clock;
        const first = sandboxOf(reader(readsInBudget), { limits, now });
        expect(first.open()?.poll()?.locationId).toBe('here');
        first.sandbox.dispose();
        /* the same second, a new sandbox: one more read is past the plugin's budget */
        const second = sandboxOf(reader(1), { limits, now });
        expect(second.open()?.poll()).toBeNull();
        expect(second.lines.join('\n')).toMatch(/off until restart: read \d+ bytes .*budget/);
        /* with a fresh object the same sandbox reads, so it is the shared object that refused */
        const fresh = sandboxOf(reader(1), { limits: new PluginLimits(), now });
        expect(fresh.open()?.poll()?.locationId).toBe('here');
        clock += 1000;
        const later = sandboxOf(reader(1), { limits, now });
        expect(later.open()?.poll()?.locationId).toBe('here');
    }, 60_000);

    it('GAMECODE-18: two sandboxes open at once for one plugin read from one budget', () => {
        const limits = new PluginLimits();
        const now = () => 0;
        const a = sandboxOf(reader(readsInBudget / 2), { limits, now });
        const b = sandboxOf(reader(readsInBudget / 2 + 1), { limits, now });
        expect(a.open()?.poll()?.locationId).toBe('here');
        expect(b.open()?.poll()).toBeNull();
        expect(b.lines.join('\n')).toMatch(/budget/);
        expect(a.lines.join('\n')).not.toMatch(/budget/);
    }, 60_000);

    /* a clock that moves a millisecond a reading, as the restart tests' do */
    const stallingGuest = guest(
        'if (stalls[h]) for (;;) {} return JSON.stringify(base);',
        'stalls[h] = JSON.parse(info).commandLine.length > 0; return true;',
        'const stalls = {};',
    );

    it('GAMECODE-18: a sandbox closed and another opened does not renew the restart budget', () => {
        const limits = new PluginLimits();
        const clock = { ms: 0 };
        const now = () => (clock.ms += 1);
        const stall = memory({ commandLine: ['stall'] });
        const first = sandboxOf(stallingGuest, { limits, now, mem: stall });
        first.open()?.poll();
        /* the restart a first stall gets at once is spent from the plugin's budget */
        const again = first.open();
        again?.poll();
        const wait = again?.switchedOff?.()?.retryInMs ?? 0;
        expect(wait).toBeGreaterThan(29_000);
        first.sandbox.dispose();
        const second = sandboxOf(stallingGuest, { limits, now, mem: stall });
        /* switched off for the plugin, so no session opens during the wait (see the next test) */
        expect(second.open()).toBeNull();
        expect(second.source.switchedOff?.()?.retryInMs).toBeGreaterThan(29_000);
        /* with limits of their own the new sandbox's first stall may restart at once */
        const fresh = sandboxOf(stallingGuest, { limits: new PluginLimits(), now, mem: stall });
        const freshSession = fresh.open();
        freshSession?.poll();
        expect(freshSession?.switchedOff?.()?.retryInMs).toBe(0);
    }, 60_000);

    it('GAMECODE-18: a sandbox opened during the wait starts no session, and one opened after it spends a restart', () => {
        const limits = new PluginLimits();
        const clock = { ms: 0 };
        const now = () => (clock.ms += 1);
        const stall = memory({ commandLine: ['stall'] });
        const first = sandboxOf(stallingGuest, { limits, now, mem: stall });
        first.open()?.poll();
        first.open()?.poll();
        first.sandbox.dispose();
        /* closed and reopened at the same clock: the plugin is still told to wait */
        const during = sandboxOf(stallingGuest, { limits, now, mem: stall });
        expect(during.open()).toBeNull();
        expect(during.source.switchedOff?.()?.retryInMs).toBeGreaterThan(29_000);
        clock.ms += 31_000;
        const after = sandboxOf(stallingGuest, { limits, now, mem: stall });
        const session = after.open();
        expect(session).not.toBeNull();
        /* its restart was spent: the next stall waits twice as long */
        session?.poll();
        expect(session?.switchedOff?.()?.retryInMs).toBeGreaterThan(59_000);
    }, 60_000);

    it("GAMECODE-18: a breach in one sandbox switches off the plugin's other open sandbox too", () => {
        const limits = new PluginLimits();
        const now = () => 0;
        const a = sandboxOf(reader(readsInBudget + 1), { limits, now });
        /* B reads nothing, so only the plugin's switch-off can stop it */
        const b = sandboxOf(guest('return JSON.stringify(base);'), { limits, now });
        const sessionB = b.open();
        expect(sessionB?.switchedOff?.()).toBeNull();
        expect(a.open()?.poll()).toBeNull();
        expect(sessionB?.poll()).toBeNull();
        expect(sessionB?.switchedOff?.()).not.toBeNull();
        expect(b.source.switchedOff?.()).not.toBeNull();
    }, 60_000);

    it("GAMECODE-18: asking the sandbox that broke a limit does not write its old breach back after another's restart", () => {
        const limits = new PluginLimits();
        const spend = vi.spyOn(limits.restarts, 'spend');
        const now = () => 0;
        const a = sandboxOf(reader(readsInBudget + 1), { limits, now });
        const b = sandboxOf(guest('return JSON.stringify(base);'), { limits, now });
        /* A breaks the read budget: the plugin is off */
        expect(a.open()?.poll()).toBeNull();
        expect(limits.switchedOffFor).not.toBeNull();
        /* B opens a session once the wait allows (a breach waits for nothing at first): a restart */
        const sessionB = b.open();
        expect(sessionB).not.toBeNull();
        expect(limits.switchedOffFor).toBeNull();
        expect(spend).toHaveBeenCalledTimes(1);
        /* asking A, by its source or its old session, writes nothing */
        expect(a.source.switchedOff?.()).toBeNull();
        expect(limits.switchedOffFor).toBeNull();
        expect(sessionB?.poll()?.locationId).toBe('here');
        expect(sessionB?.switchedOff?.()).toBeNull();
        /* A's next session has a fresh runtime, and no second restart is spent for the one served */
        const sessionA = a.open();
        expect(sessionA).not.toBeNull();
        expect(spend).toHaveBeenCalledTimes(1);
        expect(limits.switchedOffFor).toBeNull();
    }, 60_000);

    it("GAMECODE-18: a healthy sandbox's session closed while the plugin is off is closed in its guest", () => {
        const limits = new PluginLimits();
        const now = () => 0;
        const a = sandboxOf(reader(readsInBudget + 1), { limits, now });
        /* the guest's close says it ran by failing (a read can't: the shared read budget is spent) */
        const code = guest('return JSON.stringify(base);').replace(
            'closeSession: () => undefined',
            "closeSession: () => { throw new Error('closed in guest'); }",
        );
        const b = sandboxOf(code, { limits, now });
        const sessionB = b.open();
        expect(sessionB).not.toBeNull();
        a.open()?.poll();
        expect(limits.switchedOffFor).not.toBeNull();
        sessionB?.close();
        expect(b.lines.join('\n')).toMatch(/close failed: .*closed in guest/);
    }, 60_000);

    it("GAMECODE-18: a healthy sandbox's old session, after its runtime was replaced, says it is over and records no problem", () => {
        const limits = new PluginLimits();
        const now = () => 0;
        const problems: unknown[] = [];
        const a = sandboxOf(reader(readsInBudget + 1), { limits, now });
        /* B has no way to fail on its own: only the plugin's switch-off and restart touch it */
        const b = sandboxOf(guest('return JSON.stringify(base);'), {
            limits,
            now,
            onProblem: p => problems.push(p),
        });
        const old = b.open();
        expect(old?.switchedOff?.()).toBeNull();
        a.open()?.poll();
        expect(limits.switchedOffFor).not.toBeNull();
        /* B's next session spends the restart and replaces B's runtime under the old session */
        expect(b.open()).not.toBeNull();
        expect(limits.switchedOffFor).toBeNull();
        expect(old?.switchedOff?.()).toEqual({ retryInMs: 0 });
        expect(old?.poll()).toBeNull();
        expect(old?.poll()).toBeNull();
        expect(problems).toEqual([]);
        old?.close();
        expect(problems).toEqual([]);
    }, 60_000);

    it('GAMECODE-18: a failed start is remembered by the plugin, so a reopened sandbox does not say it again', () => {
        const limits = new PluginLimits();
        const code = guest('return JSON.stringify(base);', "throw new Error('no start');");
        const now = () => 0;
        const first = sandboxOf(code, { limits, now });
        expect(first.open()).toBeNull();
        expect(first.open()).toBeNull();
        expect(first.lines.filter(l => /failed to start/.test(l))).toHaveLength(1);
        first.sandbox.dispose();
        const second = sandboxOf(code, { limits, now });
        expect(second.open()).toBeNull();
        expect(second.lines.filter(l => /failed to start/.test(l))).toHaveLength(0);
        const fresh = sandboxOf(code, { limits: new PluginLimits(), now });
        expect(fresh.open()).toBeNull();
        expect(fresh.lines.filter(l => /failed to start/.test(l))).toHaveLength(1);
    });

    /* The WebAssembly cap's criterion is built only in part: the cap on a module's memory is the plugin's limits'
     * and a sandbox takes it from them. A sum over two sandboxes' modules is not built. */
    it('the WebAssembly cap: a sandbox caps its WebAssembly memory at what the plugin limits say', () => {
        const wasm = [{ file: 'g.wasm', bytes: growModule({ min: 1 }) }];
        const grown = (limits: PluginLimits) => {
            const code = guest(
                `return JSON.stringify({ ...base, locationId: String(__gsWasm.call("g.wasm", "grow", 5)) });`,
            );
            return sandboxOf(code, { limits, now: () => 0, wasm })
                .open()
                ?.poll()?.locationId;
        };
        /* the page the module had before it grew by 5, within the default cap */
        expect(grown(new PluginLimits())).toBe('1');
        /* a cap of two pages refuses the growth */
        expect(grown(new PluginLimits(2 * 64 * 1024))).toBe('-1');
    });
});
