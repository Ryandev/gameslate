import {
    FILE_GRANT_KEY_PREFIX,
    fileGrantPermissions,
    guardNotNull,
    type FileGrant,
    type PluginPermission,
} from '@mabelguide/sdk';

/* One grant's permission, as the page shows it now and under the key it had before a `*` folder
 * part carried its mark (FILES-29). */
function keysOf(grant: FileGrant): { now: PluginPermission; former: PluginPermission } {
    const [now] = fileGrantPermissions([grant]);
    const [former] = fileGrantPermissions([{ folder: grant.folder, pattern: grant.pattern }]);
    guardNotNull(now, 'a grant has a permission');
    guardNotNull(former, 'a grant has a permission');
    return { now, former };
}

/** What a held update still asks, given the file grants not yet allowed: a file line the player
 * has allowed elsewhere (or the manifest dropped) is no longer asked; a line stored under the
 * older, unmarked key of a grant still not allowed is asked, as the line it is now, never
 * counted as allowed (FILES-30). Other permissions stay as they were. */
export function currentWants(
    wants: readonly PluginPermission[],
    unaccepted: readonly FileGrant[],
): PluginPermission[] {
    const asked = new Map<string, PluginPermission>();
    for (const g of unaccepted) {
        const { now, former } = keysOf(g);
        asked.set(now.key, now);
        asked.set(former.key, now);
    }
    const kept = new Map<string, PluginPermission>();
    for (const w of wants) {
        const line = w.key.startsWith(FILE_GRANT_KEY_PREFIX) ? asked.get(w.key) : w;
        if (line) kept.set(line.key, line);
    }
    return [...kept.values()];
}
