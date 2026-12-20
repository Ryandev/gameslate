import type { EnginePin } from './engineBuild.js';
import type { EngineState } from './engineInfo.js';

/** The engine's files, from the same place its frame loads them. */
export const ENGINE_WASM_PATH = 'engine/websockets-doom.wasm';
export const ENGINE_JS_PATH = 'engine/websockets-doom.js';

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const short = (sha: string) => `${sha.slice(0, 12)}…`;

/**
 * Refuses an engine that is not the pinned build (DEMO-04): the plugin's offsets are right for
 * one wasm only, and reading another's memory with them would show the wrong game state as fact;
 * and the JS glue runs in the page's own origin, so it is pinned too. The description and both
 * files themselves must be the pin; the reason is for the screen.
 */
export async function verifyEngine(
    fetchFn: typeof fetch,
    state: EngineState,
    pin: EnginePin,
    /** reads a file's body: the page passes one that shows its progress (DEMO-34) */
    readBody: (path: string, response: Response) => Promise<ArrayBuffer> = (_p, r) =>
        r.arrayBuffer(),
): Promise<EngineState> {
    if (state.state !== 'ready') return state;
    const { wasmSha256, jsSha256 } = state.info;
    if (wasmSha256 !== pin.wasmSha256 || jsSha256 !== pin.jsSha256) {
        return {
            state: 'refused',
            message: `its description names a build (${short(wasmSha256)}, ${short(jsSha256)}) other than the one this page reads (${short(pin.wasmSha256)}, ${short(pin.jsSha256)})`,
        };
    }
    try {
        for (const [what, path, expected] of [
            ['wasm', ENGINE_WASM_PATH, pin.wasmSha256],
            ['JS glue', ENGINE_JS_PATH, pin.jsSha256],
        ] as const) {
            const response = await fetchFn(path, { cache: 'no-cache' });
            if (!response.ok) {
                return {
                    state: 'broken',
                    message: `the engine's ${what}: HTTP ${response.status}`,
                };
            }
            const actual = await sha256Hex(await readBody(path, response));
            if (actual !== expected) {
                return {
                    state: 'refused',
                    message: `the engine's ${what} is build ${short(actual)}, not the ${short(expected)} this page reads`,
                };
            }
        }
        return state;
    } catch (e) {
        /* Recovered: a failed engine check is reported as the broken state, which the page shows. */
        return { state: 'broken', message: e instanceof Error ? e.message : String(e) };
    }
}
