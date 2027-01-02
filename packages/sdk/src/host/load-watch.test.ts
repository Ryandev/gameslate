import { describe, expect, it } from 'vitest';
import { ASSET_LIMITS } from './asset-sandbox-core.js';
import { AssetSandbox, InputSet } from './asset-sandbox.js';
import { engineStopped, loadQuickJs, PluginFault, QuickJsGuest } from './quickjs-guest.js';

/* The time limit of a load holds whatever the code does (PLUGINLOAD-26). On the real clock, since
 * that is what stops it: each says only that it ended, which without the limit takes minutes or years. */

/* two more ways for a file never to end */
const LONG_SEARCH = `const long = 'ab'.repeat(2_000_000); let found = 0;
    for (let i = 0; i < 9_000; i++) found += long.indexOf('bb');`;
const LONG_MATCH = `/^(a+)+$/.test('a'.repeat(40) + 'b');`;

/* a module whose `f` fills its memory `times` times over, with no loop: nothing stops it between two */
function fillingModule(times: number, pages = 256): Uint8Array<ArrayBuffer> {
    const leb = (value: number): number[] =>
        value < 128 ? [value] : [(value & 127) | 128, ...leb(value >>> 7)];
    const section = (id: number, body: number[]) => [id, ...leb(body.length), ...body];
    const text = (word: string) => [word.length, ...new TextEncoder().encode(word)];
    /* i32.const 0, i32.const 7, i32.const 16777216, memory.fill */
    const fill = [0x41, 0, 0x41, 7, 0x41, 0x80, 0x80, 0x80, 0x08, 0xfc, 11, 0];
    const body = [0, ...Array.from({ length: times }, () => fill).flat(), 0x0b];
    return new Uint8Array([
        ...[0, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
        ...section(1, [1, 0x60, 0, 0]),
        ...section(2, [1, ...text('env'), ...text('memory'), 2, 1, ...leb(pages), ...leb(pages)]),
        ...section(3, [1, 0]),
        ...section(7, [1, ...text('f'), 0, 0]),
        ...section(10, [1, ...leb(body.length), ...body]),
    ]);
}

type Engine = Awaited<ReturnType<typeof loadQuickJs>>;
const LIMITS = {
    memoryBytes: 32 * 1024 * 1024,
    stackBytes: 512 * 1024,
    loadMs: 200,
    loadWallMs: 1_000,
    callMs: 200,
    callWallMs: 800,
};

const guest = (engine: Engine, code: string, lines: string[] = [], limits = LIMITS) =>
    new QuickJsGuest(engine, {
        name: 'demo',
        code,
        file: 'live.js',
        limits,
        apiGlobal: '__gs',
        host: {},
        log: line => lines.push(line),
    });
function faultOf(run: () => unknown): { message: string; kind: string } {
    try {
        run();
    } catch (error) {
        if (error instanceof PluginFault) return { message: error.message, kind: error.kind };
        throw error;
    }
    throw new Error('nothing stopped it');
}
const fine = `globalThis.__gs = { describe: () => 'said' };`;

describe('PLUGINLOAD-26: a load ends at its time whatever its code does', () => {
    it.each([
        ['one long search after another', LONG_SEARCH],
        ['one match that never ends', LONG_MATCH],
    ])(
        'PLUGINLOAD-26: as the file runs (%s), in the words of any slow load',
        async (_kind, slow) => {
            const engine = await loadQuickJs();
            const looping = faultOf(() => guest(engine, 'while (true) {}'));
            expect(engineStopped(engine)).toBe(false);
            expect(faultOf(() => guest(engine, `${fine} ${slow}`))).toEqual(looping);
            expect(looping).toEqual({ message: 'demo: loading: interrupted', kind: 'over-time' });
            expect(engineStopped(engine)).toBe(true);
        },
    );

    it('PLUGINLOAD-26: in a call of the load, and the guest is off and can be let go', async () => {
        const engine = await loadQuickJs();
        const lines: string[] = [];
        const sandbox = guest(
            engine,
            `globalThis.__gs = { describe: () => { ${LONG_MATCH} } };`,
            lines,
        );
        expect(faultOf(() => sandbox.call('describe', [], 'load'))).toEqual({
            message: 'demo: describe: interrupted',
            kind: 'over-time',
        });
        expect(sandbox.switchedOffFor?.kind).toBe('over-time');
        expect(lines).toHaveLength(1);
        expect(() => sandbox.call('describe', [])).toThrow('switched off');
        sandbox.dispose();
    });

    it('PLUGINLOAD-26: nothing runs again in an engine stopped halfway', async () => {
        const engine = await loadQuickJs();
        const before = guest(engine, fine);
        expect(before.call('describe', [])).toBe('said');
        faultOf(() => guest(engine, LONG_MATCH));
        expect(() => before.call('describe', [])).toThrow('its engine was stopped');
        expect(before.switchedOff).toBe(true);
        expect(faultOf(() => guest(engine, fine)).message).toMatch('its engine was stopped');
        before.dispose();
        /* and another engine is not touched by it */
        expect(guest(await loadQuickJs(), fine).call('describe', [])).toBe('said');
    });

    /* each does a second or more of work that does end, so that a limit which doesn't hold fails the
     * test and never hangs it */
    const SECONDS_OF_WORK = 'for (let i = 0; i < 60_000_000; i++);';
    it.each([
        ['time', SECONDS_OF_WORK, 'demo: loading: interrupted', 'over-time'],
        [
            'memory',
            'globalThis.kept = []; for (let i = 0; i < 100; i++) kept.push(new Uint8Array(1 << 20).fill(1));',
            'demo: loading: out of memory',
            'over-memory',
        ],
    ])(
        'PLUGINLOAD-27: what the file exposes is read within the load, its %s limit too',
        async (_limit, work, message, kind) => {
            const engine = await loadQuickJs();
            const code = `Object.defineProperty(globalThis, '__gs', { get() { ${work} return {}; } });`;
            /* the memory's has time to spare: a loaded machine took 1.6 s to fill it (2027-01-02) */
            const limits =
                kind === 'over-memory' ? { ...LIMITS, loadMs: 30_000, loadWallMs: 30_000 } : LIMITS;
            expect(faultOf(() => guest(engine, code, [], limits))).toEqual({ message, kind });
        },
    );

    /* the host's own function holds the thread `ms` and does no work in it, as a PC does that gives its
     * time to others; the loop after it is long enough for the engine to look at its limits */
    const held = async (ms: number) => {
        const code = `__gsHost.hold(); for (let i = 0; i < 60_000; i++); ${fine}`;
        const hold = () => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
        return new QuickJsGuest(await loadQuickJs(), {
            name: 'demo',
            code,
            file: 'live.js',
            limits: LIMITS,
            apiGlobal: '__gs',
            host: { __gsHost: { hold } },
            log: () => undefined,
        });
    };

    it('PLUGINLOAD-34: a load that had to wait for the PC is not stopped for it, nor switched off', async () => {
        const sandbox = await held(3 * LIMITS.loadMs);
        expect(sandbox.switchedOff).toBe(false);
        expect(sandbox.call('describe', [], 'load')).toBe('said');
        sandbox.dispose();
    });

    it('PLUGINLOAD-34: nor is a call of the load, however long it waited', async () => {
        const hold = () => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
        const sandbox = new QuickJsGuest(await loadQuickJs(), {
            name: 'demo',
            code: `globalThis.__gs = { describe: () => { __gsHost.hold(); return 'said'; } };`,
            file: 'live.js',
            limits: LIMITS,
            apiGlobal: '__gs',
            host: { __gsHost: { hold } },
            log: () => undefined,
        });
        expect(sandbox.call('describe', [], 'load')).toBe('said');
        expect(sandbox.switchedOff).toBe(false);
        sandbox.dispose();
    });

    it('PLUGINLOAD-34: it has an end all the same, on the clock on the wall', async () => {
        await expect(held(LIMITS.loadWallMs + 100)).rejects.toThrow('demo: loading: interrupted');
    });

    it('PLUGINLOAD-27: nothing of the guest is reached outside a call of it', async () => {
        const sandbox = guest(await loadQuickJs(), fine);
        expect(() => sandbox.vm).toThrow('only within a call');
        expect(sandbox.call('describe', [])).toBe('said');
        expect(() => sandbox.vm).toThrow('only within a call');
        sandbox.dispose();
    });

    const MODULE_CALLS = [
        "call('m.wasm', 'f')",
        "read('m.wasm', 0, 1)",
        "write('m.wasm', 0, new ArrayBuffer(1))",
        "memoryBytes('m.wasm')",
    ];
    /* what each way into a module answers, as a list */
    const CALLS = `[${MODULE_CALLS.map(
        call =>
            `(() => { try { __gsWasm.${call}; return 'ran'; } catch (e) { return e.message; } })()`,
    ).join(', ')}]`;
    const refusals = MODULE_CALLS.map(
        () =>
            'a WebAssembly module is not called while its plugin loads: call it in the work that needs it',
    );
    /* one fill: it ends at once, so a module that does run fails the test and never holds it */
    const wasm = {
        modules: [{ file: 'm.wasm', bytes: fillingModule(1) }],
        functions: () => ({}),
        maxMemoryBytes: 16 << 20,
        maxReadBytes: 1,
    };

    it('PLUGINLOAD-28: no module of a plugin runs while it loads, and one runs in a call after', async () => {
        const sandbox = new QuickJsGuest(await loadQuickJs(), {
            name: 'demo',
            code: `const asRun = ${CALLS};
                globalThis.__gs = { describe: () => [asRun, ${CALLS}], poll: () => ${CALLS} };`,
            file: 'live.js',
            limits: LIMITS,
            apiGlobal: '__gs',
            host: {},
            log: () => undefined,
            wasm,
        });
        expect(sandbox.call('describe', [], 'load')).toEqual([refusals, refusals]);
        expect(sandbox.call('poll', [], 5_000)).toEqual(['ran', 'ran', 'ran', 'ran']);
        sandbox.dispose();
    });

    it('PLUGINLOAD-28: nor while asset code says its games', async () => {
        const sandbox = new AssetSandbox(await loadQuickJs(), {
            name: 'demo',
            code: `globalThis.__gsAssets = { games: () => ${CALLS} };`,
            inputs: new InputSet([]),
            log: () => undefined,
            wasm: wasm.modules,
        });
        expect(sandbox.games()).toEqual(refusals);
        sandbox.dispose();
    });

    it('PLUGINLOAD-29: a look at asset code for its games has small limits, not a build’s', async () => {
        const engine = await loadQuickJs();
        const look = (forGames: boolean) => {
            const filling =
                'for (let i = 0; i < 200; i++) kept.push(new Uint8Array(1 << 20).fill(1));';
            const sandbox = new AssetSandbox(engine, {
                name: 'demo',
                code: `globalThis.kept = []; globalThis.__gsAssets = { games: () => { ${filling} return []; } };`,
                inputs: new InputSet([]),
                log: () => undefined,
                now: () => 0,
                ...(forGames ? { forGames } : {}),
            });
            return sandbox.games();
        };
        expect(() => look(true)).toThrow(/out of memory/);
        expect(look(false)).toEqual([]);
    });

    it('PLUGINLOAD-26: asset code that lists its games has the time of a load, not of a build', async () => {
        let clock = 0;
        const sandbox = new AssetSandbox(await loadQuickJs(), {
            name: 'demo',
            code: 'globalThis.__gsAssets = { games: () => { while (true) {} } };',
            inputs: new InputSet([]),
            log: () => {},
            now: () => (clock += 1000),
        });
        const started = clock;
        expect(() => sandbox.games()).toThrow('demo: games: interrupted');
        expect(clock - started).toBeLessThan(2 * ASSET_LIMITS.loadMs);
    });
});
