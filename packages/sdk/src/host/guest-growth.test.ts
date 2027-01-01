import { afterEach, describe, expect, it } from 'vitest';
import { PluginSandbox } from './live-sandbox.js';
import { PluginFault } from './quickjs-guest-core.js';
import { loadQuickJs } from './quickjs-guest.js';
import { SANDBOX_LIMITS } from './sandbox-limits.js';
import { stillClock } from './testing/still-clock.js';

/* A guest that fills its memory is ended by the memory it may have (PLUGINLOAD-25). No test here is
 * on time: each loop ends by itself, so without the limit it fails on what it got away with. */

const MB = 1024 * 1024;
const MOST_GROWN = 2 * SANDBOX_LIMITS.memoryBytes;

const open: PluginSandbox[] = [];
afterEach(() => {
    for (const sandbox of open.splice(0)) sandbox.dispose();
});

type Engine = Awaited<ReturnType<typeof loadQuickJs>>;
const described = `globalThis.__gs = { describe: () => 'said' };`;

function load(engine: Engine, body: string, memoryBytes?: number): PluginSandbox {
    const sandbox = new PluginSandbox(engine, `${described} { ${body} }`, 'demo', {
        log: () => {},
        now: stillClock,
        ...(memoryBytes === undefined ? {} : { memoryBytes }),
    });
    open.push(sandbox);
    return sandbox;
}
function faultOf(engine: Engine, body: string, memoryBytes?: number): unknown {
    try {
        load(engine, body, memoryBytes);
    } catch (error) {
        return error instanceof PluginFault ? error.kind : error;
    }
    return 'loaded';
}
const grown = (engine: Engine) => engine.getWasmMemory().buffer.byteLength;
const strings = (count: number) =>
    `globalThis.held = []; for (let i = 0; i < ${count}; i++) held.push('x'.repeat(1_000_000));`;

describe('PLUGINLOAD-25: a guest that fills its memory', () => {
    it.each([
        ['long strings', strings(200)],
        [
            'byte arrays',
            'const held = []; for (let i = 0; i < 200; i++) held.push(new Uint8Array(1_000_000));',
        ],
        [
            /* the engine has no room left to make its own error in */
            'small objects',
            'const held = []; for (let i = 0; i < 3_000_000; i++) held.push({ id: i });',
        ],
    ])('PLUGINLOAD-25: is ended as over its memory (%s)', async (_kind, body) => {
        const engine = await loadQuickJs();
        const before = grown(engine);
        expect(faultOf(engine, body)).toBe('over-memory');
        expect(grown(engine) - before).toBeLessThanOrEqual(MOST_GROWN);
    });

    it('PLUGINLOAD-25: leaves the next guest of the same engine its whole room', async () => {
        const engine = await loadQuickJs();
        load(engine, strings(25));
        const before = grown(engine);
        load(engine, strings(25));
        load(engine, strings(25));
        /* more than one guest may add, and no guest was refused for what the others hold */
        expect(grown(engine) - before).toBeGreaterThan(40 * MB);
        expect(faultOf(engine, strings(200))).toBe('over-memory');
    });

    it('PLUGINLOAD-25: has less where the plugin has less, as an open game does', async () => {
        const engine = await loadQuickJs();
        expect(faultOf(engine, strings(60), 16 * MB)).toBe('over-memory');
        expect(faultOf(await loadQuickJs(), strings(12), 16 * MB)).toBe('loaded');
    });

    it('PLUGINLOAD-25: a guest that throws null with room left only threw', async () => {
        expect(faultOf(await loadQuickJs(), 'throw null;')).toBe('threw');
    });

    it('PLUGINLOAD-25: the engine’s memory is held only while the guest runs', async () => {
        const engine = await loadQuickJs();
        expect(faultOf(engine, strings(200))).toBe('over-memory');
        expect(() => engine.getWasmMemory().grow(MOST_GROWN / 65_536)).not.toThrow();
    });
});
