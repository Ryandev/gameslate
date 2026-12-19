import { z } from 'zod';

/*
 * What the page and its extraction Worker say to each other (DEMO-07). The Worker runs the
 * plugin's asset code, which is untrusted, away from the page's thread: the page can stop it, and
 * it holds no handle to the page, the engine or the network beyond what the page sends it.
 */

export interface MapJobRequest {
    /** the plugin's asset code (assets.js) */
    pluginCode: string;
    pluginId: string;
    gameId: string;
    /** the game's WAD, transferred (not copied) */
    wad: ArrayBuffer;
    wadName: string;
    /** the address of QuickJS's WebAssembly, on the page's own origin */
    quickJsWasm: string;
}

export const MapJobReplySchema = z.discriminatedUnion('type', [
    z.object({
        type: z.literal('done'),
        /** each file the extraction wrote, by path relative to the game's folder (text, or a picture's bytes) */
        files: z.array(
            z.tuple([
                z.string(),
                z.union([
                    z.string(),
                    z.custom<Uint8Array<ArrayBuffer>>(v => v instanceof Uint8Array),
                ]),
            ]),
        ),
        built: z.number().int(),
        failed: z.array(z.object({ id: z.string(), error: z.string() })),
        notes: z.array(z.string()),
    }),
    z.object({ type: z.literal('error'), message: z.string() }),
]);
export type MapJobReply = z.infer<typeof MapJobReplySchema>;
