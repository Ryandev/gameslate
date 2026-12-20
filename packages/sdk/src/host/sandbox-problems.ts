import { PluginIdSchema } from '../plugin-package/manifest.js';
import { BuildIdSchema, PluginProblemSchema, type PluginProblem } from '../problems.js';
import type { PluginFault } from './quickjs-guest-core.js';

/*
 * The live sandbox's problem records (docs/specs/reports.md): a classified fault, with the game
 * and build its call was serving, as a record holding nothing of the plugin's text.
 */

/** What a failure was serving: the game's session, or its pack's views. */
export interface ProblemContext {
    gameId?: string;
    buildId?: string | null;
}

/** JSON a plugin returned, or the failure it is (REPORTS-10). */
export const parseOutput = (raw: string): { ok: true; value: unknown } | { ok: false } => {
    try {
        return { ok: true, value: JSON.parse(raw) };
    } catch {
        /* Recovered: output that isn't JSON is the failure this result reports. */
        return { ok: false };
    }
};

/** The record of a fault: its kind and detail, the game and build where they are ids. */
export function problemOf(fault: PluginFault, at: ProblemContext, path?: string): PluginProblem {
    const gameId = PluginIdSchema.safeParse(at.gameId);
    const buildId = BuildIdSchema.safeParse(at.buildId);
    return PluginProblemSchema.parse({
        kind: fault.kind,
        ...fault.detail,
        ...(gameId.success ? { gameId: gameId.data } : {}),
        ...(buildId.success ? { buildId: buildId.data } : {}),
        /* a whole output that is wrong has no path to give */
        ...(path === undefined || path === '' ? {} : { path }),
    });
}
