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
});
/** The first message: open the plugin's code over the game's files and list its parts. Nothing is
 * built until a place is asked for (DEMO-51). */
export type MapJobRequest = z.infer<typeof MapJobRequestSchema>;

/** Every later message: build the map of one place, and what its parts wait for (DEMO-51). */
export const LevelRequestSchema = z.object({
    type: z.literal('level'),
    location: z.string().min(1),
});
export type LevelRequest = z.infer<typeof LevelRequestSchema>;

const FailedSchema = z.array(z.object({ id: z.string(), error: z.string() }));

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
    /** the plugin's code is open over the files, its parts listed (what it noted with them) */
    z.object({ type: z.literal('opened'), notes: z.array(z.string()) }),
    /** one place's asking is over: how many parts name it (0: it has no map to build), how many of
     * those and of what they waited for were built by this asking, and which failed with why */
    z.object({
        type: z.literal('level'),
        location: z.string(),
        matched: z.number().int().nonnegative(),
        built: z.number().int().nonnegative(),
        failed: FailedSchema,
    }),
    z.object({ type: z.literal('error'), message: z.string() }),
]);
export type MapJobReply = z.infer<typeof MapJobReplySchema>;
