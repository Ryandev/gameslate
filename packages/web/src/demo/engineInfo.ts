import { z } from 'zod';

/** `engine/engine.json`, written by the engine build: what the page may attach to. */
export const EngineInfoSchema = z.object({
    /** sha256 of the engine's wasm: the build the plugin's offsets were verified against */
    wasmSha256: z.string().regex(/^[0-9a-f]{64}$/),
    /** sha256 of the engine's JS glue, which runs in the page's origin */
    jsSha256: z.string().regex(/^[0-9a-f]{64}$/),
    /** where the GPL-2 source for this build is offered */
    sourceOffer: z.string(),
    /** where the engine keeps the globals the plugin reads (byte addresses in its memory), from the
     * build's link map */
    symbols: z.record(z.string(), z.number().int().nonnegative()).optional(),
});
export type EngineInfo = z.infer<typeof EngineInfoSchema>;

export type EngineState =
    | { state: 'loading' }
    | { state: 'absent' }
    | { state: 'broken'; message: string }
    /** a wasm that is not the build the page reads: shown, and no frame is made */
    | { state: 'refused'; message: string }
    | { state: 'ready'; info: EngineInfo };

/**
 * Reads the engine's description. A build without an engine (404) is a designed-for state the
 * page says so about; a description that isn't well-formed, or any other failure, is shown as
 * broken, never as absent.
 */
export async function loadEngineInfo(fetchFn: typeof fetch): Promise<EngineState> {
    let response: Response;
    try {
        response = await fetchFn('engine/engine.json', { cache: 'no-cache' });
    } catch (e) {
        /* Recovered: a failed fetch of the engine info is reported as the broken state, which the page shows. */
        return { state: 'broken', message: e instanceof Error ? e.message : String(e) };
    }
    if (response.status === 404) return { state: 'absent' };
    if (!response.ok) return { state: 'broken', message: `engine.json: HTTP ${response.status}` };
    const parsed = EngineInfoSchema.safeParse(await response.json().catch(() => undefined));
    return parsed.success
        ? { state: 'ready', info: parsed.data }
        : { state: 'broken', message: 'engine.json is not a description of an engine build' };
}
