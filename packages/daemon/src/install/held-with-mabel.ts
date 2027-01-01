import type { Os } from '@mabelguide/sources';
import type { WindowsProgram } from '../attach/windows-programs.js';

/** What a held plugin's card says (PLUGINS-102): a fixed sentence in the core's words. */
export const UPDATES_WITH_MABEL = "This plugin's updates come with Mabel.";

/**
 * The plugins that stay at the version this Mabel pins (PLUGINS-102): on an OS that reads PC
 * games (`games` is there), every plugin with a game on the core's hand-made list. Such a
 * plugin's Windows games are read only while it is the pinned one (WINGAME-02), so a newer
 * version from its link would quietly stop them. Elsewhere nothing is held.
 */
export function heldWithMabel(
    os: Pick<Os, 'games'>,
    programs: readonly Pick<WindowsProgram, 'pluginId'>[],
): (id: string) => boolean {
    const ids = new Set(os.games === undefined ? [] : programs.map(p => p.pluginId));
    return id => ids.has(id);
}
