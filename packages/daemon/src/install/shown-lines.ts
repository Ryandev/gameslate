import {
    FILE_GRANT_KEY_PREFIX,
    addedPermissions,
    fileGrantPermissions,
    guard,
    pluginPermissions,
    type PluginManifest,
    type PluginPermission,
} from '@gameslate/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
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

const LOOK_AGAIN = (id: string) => `${id}'s update changed since you looked at it: look again`;

/** Throws unless every permission `manifest` adds to the `held` ones is among the keys `shown`. */
export function requirePermissionsShown(
    id: string,
    shown: readonly string[],
    held: readonly PluginPermission[],
    manifest: PluginManifest,
): void {
    const added = addedPermissions(held, pluginPermissions(manifest, PERMISSION_CONTEXT));
    guard(
        added.every(w => shown.includes(w.key)),
        LOOK_AGAIN(id),
    );
}

/** Throws unless everything a yes now would take is among the keys the card `shown`: the
 * permissions `manifest` adds to the `held` ones, and the file lines the record doesn't hold. */
export function requireShown(
    grants: Grants,
    manifest: PluginManifest,
    card: {
        id: string;
        shown: readonly string[];
        held: { permissions: readonly PluginPermission[] };
    },
): void {
    const { id, shown, held } = card;
    requirePermissionsShown(id, shown, held.permissions, manifest);
    guard(
        fileGrantPermissions(grants.getUnaccepted(manifest)).every(w => shown.includes(w.key)),
        LOOK_AGAIN(id),
    );
}
