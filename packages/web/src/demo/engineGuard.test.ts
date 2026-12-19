import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { EnginePin } from './engineBuild.js';
import { ENGINE_JS_PATH, ENGINE_WASM_PATH, verifyEngine } from './engineGuard.js';
import type { EngineState } from './engineInfo.js';

const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const js = new TextEncoder().encode('var Module = {};');
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const pin: EnginePin = { wasmSha256: sha(wasm), jsSha256: sha(js) };
const ready = (wasmSha256: string, jsSha256: string): EngineState => ({
    state: 'ready',
    info: { wasmSha256, jsSha256, sourceOffer: 'engine/source/' },
});
const good = ready(pin.wasmSha256, pin.jsSha256);

/* serves each engine file by its path, with the bytes and status given */
const serving =
    (files: Record<string, { bytes: Uint8Array<ArrayBuffer>; status?: number }>): typeof fetch =>
    url => {
        const file = files[typeof url === 'string' ? url : ''];
        return Promise.resolve(new Response(file?.bytes, { status: file?.status ?? 200 }));
    };
const both = serving({ [ENGINE_WASM_PATH]: { bytes: wasm }, [ENGINE_JS_PATH]: { bytes: js } });

describe('refusing an engine that is not the pinned build', () => {
    it('DEMO-04: the pinned wasm and JS glue pass', async () => {
        expect(await verifyEngine(both, good, pin)).toEqual(good);
    });
    it('DEMO-04: a description that names another wasm, or another JS glue, is refused, with the reason', async () => {
        for (const state of [
            ready('f'.repeat(64), pin.jsSha256),
            ready(pin.wasmSha256, 'f'.repeat(64)),
        ]) {
            const out = await verifyEngine(both, state, pin);
            expect(out.state).toBe('refused');
            expect(out.state === 'refused' && out.message).toContain(
                'other than the one this page reads',
            );
        }
    });
    it('DEMO-04: a wasm or a JS file whose bytes are not the pin is refused even when the description says it is', async () => {
        const otherWasm = serving({
            [ENGINE_WASM_PATH]: { bytes: new Uint8Array([1, 2, 3]) },
            [ENGINE_JS_PATH]: { bytes: js },
        });
        const a = await verifyEngine(otherWasm, good, pin);
        expect(a.state === 'refused' && a.message).toContain("engine's wasm");
        const otherJs = serving({
            [ENGINE_WASM_PATH]: { bytes: wasm },
            [ENGINE_JS_PATH]: {
                bytes: new TextEncoder().encode('evil()'),
            },
        });
        const b = await verifyEngine(otherJs, good, pin);
        expect(b.state === 'refused' && b.message).toContain("engine's JS glue");
    });
    it('DEMO-04: a failed read of either file is broken, not passed', async () => {
        const noJs = serving({
            [ENGINE_WASM_PATH]: { bytes: wasm },
            [ENGINE_JS_PATH]: { bytes: js, status: 500 },
        });
        expect((await verifyEngine(noJs, good, pin)).state).toBe('broken');
        const down: typeof fetch = () => Promise.reject(new Error('offline'));
        expect((await verifyEngine(down, good, pin)).state).toBe('broken');
    });
    it('DEMO-04: an engine that is absent or broken stays that, untouched', async () => {
        expect(await verifyEngine(both, { state: 'absent' }, pin)).toEqual({ state: 'absent' });
    });
});
