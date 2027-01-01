import path from 'node:path';
import { knownEntry, takenBackFor, type KnownEntry } from './known-plugins.js';
import { PLUGINS_SUBDIR } from './install-files.js';
import type { InstallState } from './install-state.js';

/*
 * A release the core takes back (PLUGINS-99): the index lists withdrawn versions and zip hashes
 * of a plugin. An installed copy of one is not loaded, and the installer replaces it by the pin,
 * even a lower one.
 */

/** Why the cog lists a plugin the core took back as refused: the core's words, never a plugin's. */
export const WITHDRAWN_REFUSAL = 'This version was taken back by Mabel and is not loaded.';

/** What a plugin says while its replacement could not be fetched yet (the core's words). */
export const WITHDRAWN_NOTICE =
    'This version was taken back by Mabel. Its replacement could not be fetched yet, so it is not loaded.';

/** The hash of the zip the folder holds: while a swap is loading it, the mark's (the record still
 * names the version being replaced, and a zip of the same version taken back has the same number);
 * otherwise the record's, only while it names the folder's version. */
function zipHashInFolder(
    state: Pick<InstallState, 'plugins' | 'loading'>,
    manifest: { id: string; version: string },
): string | undefined {
    const mark = state.loading;
    if (mark && mark.id === manifest.id && mark.next === manifest.version)
        return mark.sha256 ?? undefined;
    const recorded = Object.hasOwn(state.plugins, manifest.id)
        ? state.plugins[manifest.id]
        : undefined;
    return recorded?.version === manifest.version ? recorded.sha256 : undefined;
}

/** The loader's `isWithdrawn`: whether a found plugin in the installs folder is a version or a zip
 * the index takes back. The record's zip hash counts only while the record names the version in
 * the folder. */
export function withdrawnLoad(
    state: Pick<InstallState, 'plugins' | 'loading'>,
    root: string,
    index: readonly KnownEntry[],
): (found: { manifest: { id: string; version: string }; dir: string }) => boolean {
    const installed = path.resolve(root, PLUGINS_SUBDIR);
    return ({ manifest, dir }) => {
        if (path.dirname(path.resolve(dir)) !== installed) return false;
        const entry = knownEntry(manifest.id, index);
        const recorded = Object.hasOwn(state.plugins, manifest.id)
            ? state.plugins[manifest.id]
            : undefined;
        return takenBackFor(recorded?.kind ?? 'index', entry, {
            version: manifest.version,
            sha256: zipHashInFolder(state, manifest),
        });
    };
}
