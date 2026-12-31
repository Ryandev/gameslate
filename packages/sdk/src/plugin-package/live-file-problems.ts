import { z } from 'zod';
import { PinCategorySchema } from '../catalogue/pin-categories.js';
import { SOURCE_FACTS_LIMITS, SourceFactsShape } from '../sandbox-protocol.js';
import { FileName, Sha256Schema } from './file-name.js';

/*
 * Why a manifest's `code` and `live` don't make a plugin of one kind (GAMECODE-01, 03, 04). Apart
 * from manifest.ts, which they would only make longer, and with no runtime import of it.
 */

/**
 * A game's own file of live code, written by `mabel-plugin build`, never by hand (GAMECODE-01): its
 * name and hash, and the facts the core needs before it runs it: what its sources say of the
 * programs and builds they read (the readers find a running game by them), and the pin categories
 * its pack declares (map jobs check pins against them). What the file describes when it is opened
 * must equal them (GAMECODE-11).
 */
export const LiveFileSchema = z
    .object({
        file: FileName,
        sha256: Sha256Schema,
        sources: z.array(SourceFactsShape).max(SOURCE_FACTS_LIMITS.sourcesPerGame),
        pinCategories: z.array(PinCategorySchema).max(200),
    })
    .strict();
export type LiveFile = z.infer<typeof LiveFileSchema>;

/**
 * The first sdk whose core opens a game's own file (GAMECODE-04): a manifest with a `live` says it
 * as `minSdk`, and an older core, whose strict schema would refuse the key, says "needs a newer
 * Mabel" first (`minSdkProblemOfRaw`) and keeps the plugin it has. Written before that version is
 * out, like `MABEL_IMPORT_SDK`: the sdk release carrying the opening sets `SDK_VERSION` to it. It is
 * the version AFTER the one due before the opening is built (0.62.0 goes out without it), so a core
 * on 0.62.0 never reads a `minSdk` of 0.62.0 as meaning it can open a game's file.
 */
export const LIVE_FILES_SDK = '0.63.0';

/* two file names that one case-folding disk makes one file */
const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

type LiveProblem = { message: string; path: (string | number)[] };

export interface LiveFileInput {
    code?: unknown;
    assets?: { file: string } | undefined;
    wasm?: ReadonlyArray<{ file: string }> | undefined;
    games: ReadonlyArray<{ id: string; live?: LiveFile | undefined }>;
}

/** Adds each problem to the schema's issues. `minSdkEnough`: whether the manifest's `minSdk` is
 * `LIVE_FILES_SDK` or later. */
export function addLiveProblems(
    m: LiveFileInput,
    minSdkEnough: boolean,
    ctx: z.RefinementCtx,
): void {
    for (const found of liveFileProblems(m, minSdkEnough))
        ctx.addIssue({ code: 'custom', message: found.message, path: found.path });
}

/* Each reason names a game id, which the schema has already held to plain words, and nothing else
 * the plugin wrote. */
function liveFileProblems(m: LiveFileInput, minSdkEnough: boolean): LiveProblem[] {
    const out: LiveProblem[] = [];
    const live = m.games.flatMap((g, i) => (g.live ? [{ id: g.id, i, live: g.live }] : []));
    if (m.code !== undefined) {
        for (const g of live)
            out.push({
                message: `${g.id} has a live file beside the plugin's code: a plugin has one or the other`,
                path: ['games', g.i, 'live'],
            });
    } else {
        for (const [i, g] of m.games.entries())
            if (!g.live)
                out.push({
                    message: `${g.id} has no live file, and the plugin has no code`,
                    path: ['games', i],
                });
    }
    if (live.length === 0) return out;
    if (!minSdkEnough)
        out.push({
            message: `a game's live file needs minSdk ${LIVE_FILES_SDK} or later`,
            path: ['minSdk'],
        });
    if (m.games.length > SOURCE_FACTS_LIMITS.gamesPerPlugin)
        out.push({
            message: `a plugin by game has at most ${SOURCE_FACTS_LIMITS.gamesPerPlugin} games`,
            path: ['games'],
        });
    const others = [
        ...(m.assets ? [{ file: m.assets.file, what: "the plugin's asset code" }] : []),
        ...(m.wasm ?? []).map(w => ({ file: w.file, what: 'a WebAssembly module' })),
    ];
    for (const [n, g] of live.entries()) {
        if (g.live.sources.some(s => s.gameId !== g.id))
            out.push({
                message: `${g.id}'s live file has sources for another game`,
                path: ['games', g.i, 'live', 'sources'],
            });
        const clash = others.find(o => sameName(o.file, g.live.file));
        if (clash)
            out.push({
                message: `${g.id}'s live file is also ${clash.what}`,
                path: ['games', g.i, 'live', 'file'],
            });
        const twin = live.slice(0, n).find(o => sameName(o.live.file, g.live.file));
        if (twin)
            out.push({
                message: `${g.id} and ${twin.id} name one live file`,
                path: ['games', g.i, 'live', 'file'],
            });
    }
    return out;
}
