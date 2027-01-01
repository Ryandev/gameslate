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

const LONG_SEARCH_OF_SECONDS = LONG_SEARCH.replace('9_000', '1_500');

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
const LIMITS = { memoryBytes: 32 * 1024 * 1024, stackBytes: 512 * 1024, loadMs: 200, callMs: 200 };

const guest = (engine: Engine, code: string, lines: string[] = []) =>
    new QuickJsGuest(engine, {
        name: 'demo',
        code,
        file: 'live.js',
        limits: LIMITS,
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
            expect(faultOf(() => guest(engine, code))).toEqual({ message, kind });
        },
    );

    it('PLUGINLOAD-27: nothing of the guest is reached outside a call of it', async () => {
        const sandbox = guest(await loadQuickJs(), fine);
        expect(() => sandbox.vm).toThrow('only within a call');
        expect(sandbox.call('describe', [])).toBe('said');
        expect(() => sandbox.vm).toThrow('only within a call');
        sandbox.dispose();
    });

    it('PLUGINLOAD-28: a module that runs past every limit of a load stops it, and the guest does not go on', async () => {
        const engine = await loadQuickJs();
        const code = `${fine} try { __gsWasm.call('m.wasm', 'f'); } catch (e) {} ${LONG_SEARCH_OF_SECONDS}`;
        const fault = faultOf(
            () =>
                new QuickJsGuest(engine, {
                    name: 'demo',
                    code,
                    file: 'live.js',
                    limits: LIMITS,
                    apiGlobal: '__gs',
                    host: {},
                    log: () => undefined,
                    wasm: {
                        modules: [{ file: 'm.wasm', bytes: fillingModule(700) }],
                        functions: () => ({}),
                        maxMemoryBytes: 16 << 20,
                        maxReadBytes: 1,
                    },
                }),
        );
        expect(fault).toEqual({ message: 'demo: loading: interrupted', kind: 'over-time' });
        expect(engineStopped(engine)).toBe(true);
    });

    it.each([
        ['its own', 'for (let i = 0; i < 200; i++) kept.push(new Uint8Array(1 << 20).fill(1));'],
        ["a module's", "__gsWasm.call('m.wasm', 'f');"],
    ])(
        'PLUGINLOAD-29: a look at asset code for its games has small limits (%s memory), not a build’s',
        async (_whose, work) => {
            const look = (forGames: boolean) => {
                const sandbox = new AssetSandbox(engine, {
                    name: 'demo',
                    code: `globalThis.kept = []; globalThis.__gsAssets = { games: () => { ${work} return []; } };`,
                    inputs: new InputSet([]),
                    log: () => undefined,
                    now: () => 0,
                    wasm: [{ file: 'm.wasm', bytes: fillingModule(1, 1024) }],
                    ...(forGames ? { forGames } : {}),
                });
                return sandbox.games();
            };
            const engine = await loadQuickJs();
            expect(() => look(true)).toThrow(/out of memory|more memory than a module may have/);
            expect(look(false)).toEqual([]);
        },
    );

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
