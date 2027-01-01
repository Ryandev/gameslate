import type { PinnedSource } from '../config/build-pins.js';
import type { PluginOpener } from '../plugins/plugin-opener.js';
import { daemonLoop } from '../loop-watch.js';

/* The open of a plugin, a step of its own in every reader (PLUGINLOAD-04). The reader has matched
 * the program by the plugin's facts and asked the gate; it then awaits this, and only when it says
 * `ready` opens the game's memory and makes the session:
 *
 *   match + gate -> await the open -> gate again + the same process -> openMemory -> createSession
 *
 * The gate and the process are asked again because the player can block the game, or the process
 * can end and its id be reused, while the open is awaited. */

export interface OpenStepAsks {
    /** the gate the reader asked before (a block, a switch, a plugin waiting to restart) */
    stillAllowed(): boolean;
    /** the process matched is still the one matched: its id and its start time */
    stillTheSame(): boolean;
}

/** `failed`: the plugin could not be opened (the reader treats it as a game it can't read now);
 * `changed`: the gate or the process changed meanwhile, so no memory is opened. */
export type OpenStepResult = 'ready' | 'failed' | 'changed';

export async function openStep(
    opener: PluginOpener,
    plugin: Pick<PinnedSource, 'pluginId' | 'gameId'>,
    asks: OpenStepAsks,
): Promise<OpenStepResult> {
    const opened = await opener.open(plugin.pluginId, plugin.gameId);
    if (!opened.success) return 'failed';
    return asks.stillAllowed() && asks.stillTheSame() ? 'ready' : 'changed';
}

/** What a reader does after its open: memory, session, the listing. The look's own name timed only
 * up to its first `await`, so the rest runs under the same name or a long hold of the loop in it
 * would go unnamed (REPORTS-28). */
export function afterOpen<T>(task: string, rest: () => T): T {
    return daemonLoop.run(task, rest);
}
