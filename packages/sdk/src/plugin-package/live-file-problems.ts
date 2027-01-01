import type { z } from 'zod';
import { SOURCE_FACTS_LIMITS } from '../sandbox-protocol.js';
import type { LiveFile } from './live-file-problems-schema.js';

/**
 * The first sdk whose core opens a game's own file (GAMECODE-04): a manifest with a `live` says it
 * as `minSdk`, and an older core, whose strict schema would refuse the key, says "needs a newer
 * Mabel" first (`minSdkProblemOfRaw`) and keeps the plugin it has. Written before that version is
 * out, like `MABEL_IMPORT_SDK`: the sdk release carrying the opening sets `SDK_VERSION` to it.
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
