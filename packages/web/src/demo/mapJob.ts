import { z } from 'zod';

/*
 * What the page and its extraction Worker say to each other (DEMO-07). The Worker runs the
 * plugin's asset code, which is untrusted, away from the page's thread: the page can stop it, and
 * it holds no handle to the page, the engine or the network beyond what the page sends it.
 */

/* a real ArrayBuffer (not a SharedArrayBuffer: Response and Blob refuse one); by tag, since a
 * buffer from a Worker's realm is not `instanceof` this one's */
const isArrayBuffer = (v: unknown): v is ArrayBuffer =>
    Object.prototype.toString.call(v) === '[object ArrayBuffer]';

export const MapJobRequestSchema = z.object({
    /** the plugin's asset code (assets.js) */
    pluginCode: z.string(),
    pluginId: z.string(),
    gameId: z.string(),
    /** the game's files the plugin reads (the snapshot names them), transferred, not copied */
    inputs: z.array(
        z.object({ name: z.string().min(1), bytes: z.custom<ArrayBuffer>(isArrayBuffer) }),
    ),
    /** QuickJS's WebAssembly, downloaded once by the page (with its progress shown, DEMO-34) and
     * transferred: the Worker fetches nothing */
    quickJsWasm: z.custom<ArrayBuffer>(isArrayBuffer),
    /** the place the player is in now: the part that builds its map is built first (MAP-51) */
    firstLocation: z.string().optional(),
});
export type MapJobRequest = z.infer<typeof MapJobRequestSchema>;

/* each file an extraction wrote, by path relative to the game's folder (text, or a picture's bytes) */
const FilesSchema = z.array(
    z.tuple([
        z.string(),
        z.union([
            z.string(),
            z.custom<Uint8Array<ArrayBuffer>>(
                v =>
                    ArrayBuffer.isView(v) &&
                    Object.prototype.toString.call(v) === '[object Uint8Array]' &&
                    isArrayBuffer(v.buffer),
            ),
        ]),
    ]),
);

export const MapJobReplySchema = z.discriminatedUnion('type', [
    /** how many of the run's assets are through of how many it found (DEMO-36): before the end */
    z.object({
        type: z.literal('progress'),
        done: z.number().int().nonnegative(),
        total: z.number().int().nonnegative(),
    }),
    /** the files one part has just written, the index files with them (MAP-52, DEMO-36): the page
     * serves them at once, so the place they build draws before the run ends */
    z.object({ type: z.literal('part'), files: FilesSchema }),
    z.object({
        type: z.literal('done'),
        files: FilesSchema,
        built: z.number().int(),
        failed: z.array(z.object({ id: z.string(), error: z.string() })),
        notes: z.array(z.string()),
    }),
    z.object({ type: z.literal('error'), message: z.string() }),
]);
export type MapJobReply = z.infer<typeof MapJobReplySchema>;
