import { ServerWsMessageSchema } from '@mabelguide/sdk';
import { z } from 'zod';

/*
 * What the demo build answers instead of the PC (docs/specs/demo-page.md): the daemon's own
 * answers to the requests the app makes, recorded once at build time (tools/demo-snapshot.mjs)
 * from the real daemon with the real plugin, and the first messages of its live line.
 */

export const DemoRouteSchema = z.object({
    status: z.number().int().min(200).max(599),
    contentType: z.string(),
    /** the response's `ETag`, when the daemon sent one (the app compares it) */
    etag: z.string().optional(),
    body: z.string(),
});
/** A recorded answer, or one the page built itself (a picture is bytes, not text). */
export type DemoRoute = Omit<z.infer<typeof DemoRouteSchema>, 'body'> & {
    body: string | Uint8Array<ArrayBuffer>;
};

export const DemoDataSchema = z.object({
    /** the game and plugin whose map the page builds in the browser */
    gameId: z.string(),
    pluginId: z.string(),
    /** the game's files the plugin reads, each served at `path` beside the page */
    inputs: z.array(z.object({ name: z.string().min(1), path: z.string().min(1) })),
    /** by path, no query */
    routes: z.record(z.string(), DemoRouteSchema),
    /** what the live line says on opening, in order (each checked against the app's own schema) */
    messages: z.array(ServerWsMessageSchema),
    /** the size in bytes of each file the page downloads (the engine's two, the game's, QuickJS's),
     * by path from the page, as the build measured it: the downloads' progress reads these, as
     * Pages sends the gzip-encoded length (DEMO-34) */
    sizes: z.record(z.string(), z.number().int().nonnegative()),
    /** the build has the page's short film (hero/hero.mp4): so the page asks for it only then */
    hero: z.boolean().optional(),
});
export type DemoData = z.infer<typeof DemoDataSchema>;

/** Parses the snapshot; one bad route or message fails the whole page (fail loud). */
export function parseDemoData(raw: unknown): DemoData {
    return DemoDataSchema.parse(raw);
}
