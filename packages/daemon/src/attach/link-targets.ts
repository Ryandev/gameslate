import type { PermissionHost } from './permission-writes.js';

/** A folder switched off by a link's name before its real path was saved beside it gets it now, while
 * the link still says which folder that is (SETTINGS-297). It is off either way until the link goes, so
 * one that can't be saved is left for the next pass, and said in the journal. */
export function saveLinkTargets(
    host: Pick<PermissionHost, 'blocks' | 'linkTarget' | 'log'>,
    saved: ReadonlySet<string>,
): void {
    for (const name of saved) {
        const real = host.linkTarget(name);
        if (real === null || saved.has(real)) continue;
        const problem = host.blocks.setFolder(real, true, true);
        if (problem !== null)
            host.log(`[permissions] a switched-off link's folder was not saved: ${problem}`);
    }
}
