import type { FolderSwitches } from '../assets/extract-cli.js';
import type { PinnedSource } from '../config/build-pins.js';
import type { DirectAttach } from './direct-attach.js';
import { folderResolver, type PcGameFolders } from '../game-folders/game-folders.js';
import type { OwnReader } from './own-readers.js';
import { ReadingBlocks } from './reading-blocks.js';

/** What the daemon clears as it starts watching: a delete of maps that was interrupted (SETTINGS-721). */
export { clearLeftoversAtStart as clearLeftovers } from '../plugins/delete-leftovers.js';

/** The `extract-assets` checks of a folder the plugin offers (SETTINGS-76, FILES-43); `held`: the game's
 * folders are all off (SETTINGS-670). */
export function folderCheck(configDir: string, pc: PcGameFolders, held: boolean): FolderSwitches {
    const blocks = new ReadingBlocks(configDir, line => console.error(line));
    return {
        problem: folder =>
            held
                ? "this game's folders are off in Permissions"
                : blocks.folderProblem(folder, folderResolver(pc)),
        withoutOff: read => blocks.withoutOff(read, pc),
    };
}

/** What the readers are given when the cog's switches or the blocks change (SETTINGS-73). */
export function readerSources(direct: DirectAttach, own: readonly OwnReader[]) {
    return (sources: PinnedSource[], blocked: PinnedSource[]) => {
        direct.setPlugins(sources);
        own.forEach(r => r.setPlugins(sources, blocked));
        direct.setBlocked(blocked);
    };
}

/**
 * The block file is the player's, and may be changed by hand or by another process: this applies
 * what it says to the daemon's readers at once and then within `everyMs` (SETTINGS-73, 78), not only when a
 * plugin list or a switch changes. Calls `apply` again only when what's read or blocked changed.
 */
export function watchBlocks(
    control: {
        liveSources(): PinnedSource[];
        blockedSources(): PinnedSource[];
    },
    apply: (live: PinnedSource[], blocked: PinnedSource[]) => void,
    everyMs = 1000,
): () => void {
    const key = (live: PinnedSource[], blocked: PinnedSource[]) =>
        JSON.stringify([live.map(s => s.gameId), blocked.map(s => s.gameId)]);
    const first = { live: control.liveSources(), blocked: control.blockedSources() };
    let last = key(first.live, first.blocked);
    apply(first.live, first.blocked);
    const timer = setInterval(() => {
        const live = control.liveSources();
        const blocked = control.blockedSources();
        const now = key(live, blocked);
        if (now === last) return;
        last = now;
        apply(live, blocked);
    }, everyMs);
    return () => clearInterval(timer);
}
