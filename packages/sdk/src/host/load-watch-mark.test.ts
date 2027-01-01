import { expect, it, vi } from 'vitest';
import type * as WasmCore from './wasm-core.js';
import { loadQuickJs } from './live-sandbox.js';
import { engineHung, engineStopped, watched } from './load-watch.js';

const clock = vi.hoisted(() => ({ reads: 0 }));
vi.mock('./wasm-core.js', async importOriginal => {
    const real = await importOriginal<typeof WasmCore>();
    const workedMs = () => {
        /* the second reading is the one after the stop */
        if (++clock.reads === 2) throw new Error('no clock');
        return real.workedMs();
    };
    return { ...real, workedMs };
});

it('PLUGINLOAD-32: an engine stopped halfway is marked so even when its work cannot be read', async () => {
    const engine = await loadQuickJs();
    const endless = () => /^(a+)+$/.test(`${'a'.repeat(40)}b`);
    const stop = () =>
        watched(engine, { wallMs: 0, workMs: 0 }, endless, () => new Error('stopped'));
    expect(stop).toThrow('no clock');
    expect(engineStopped(engine)).toBe(true);
    expect(engineHung(engine)).toBe(false);
});
