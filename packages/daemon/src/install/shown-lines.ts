import {
    FILE_GRANT_KEY_PREFIX,
    fileGrantPermissions,
    guard,
    type PluginManifest,
    type PluginPermission,
} from '@gameslate/sdk';
import type { FileGrants } from '../plugins/file-grants.js';

/*
 * What an update asks of the player beyond its version: the file lines the record of allowed
 * files doesn't hold (FILES-08, 10), and the check that a yes covers only those the card showed
 * (SETTINGS-122).
 */

type Grants = Pick<FileGrants, 'findUnaccepted' | 'getUnaccepted'>;

/** What a pending update asks for now: a file line the player has since allowed elsewhere
 * (Review files, the map switch) no longer holds it; while the record can't be read, all it
 * asked for when found. */
export function wantsNow(
    grants: Grants,
    pending: { manifest: PluginManifest; wants: PluginPermission[] },
): PluginPermission[] {
    const found = grants.findUnaccepted(pending.manifest);
    if (found.kind === 'problem') return pending.wants;
    const still = new Set(fileGrantPermissions(found.grants).map(w => w.key));
    return pending.wants.filter(w => !w.key.startsWith(FILE_GRANT_KEY_PREFIX) || still.has(w.key));
}

/** Throws unless every file line a yes now would take is among the keys the card `shown`. */
export function requireShown(
    grants: Grants,
    id: string,
    shown: readonly string[],
    manifest: PluginManifest,
): void {
    const asked = fileGrantPermissions(grants.getUnaccepted(manifest));
    guard(
        asked.every(w => shown.includes(w.key)),
        `${id}'s update changed since you looked at it: look again`,
    );
}
