import { guard, type FileGrant, type PluginManifest } from '@mabelguide/sdk';
import type { FileGrants } from '../plugins/file-grants.js';

/** The yes to an installed version's files: `lines` (an update's yes covers the lines its card
 * listed and no other, FILES-48), or every line when none are given (an install whose preview
 * listed them all). One that can't be saved (checked before the swap, so a disk that filled since)
 * leaves the version in use and says so, its builds held until a Review (FILES-09). */
export function recordYes(
    grants: Pick<FileGrants, 'acceptAll' | 'accept'>,
    manifest: PluginManifest,
    lines?: readonly FileGrant[],
): void {
    try {
        if (!lines) grants.acceptAll(manifest);
        else if (lines.length > 0) {
            const problem = grants.accept(manifest, lines);
            guard(!problem, () => `${problem}`);
        }
    } catch (e) {
        throw new Error(
            `${manifest.id} ${manifest.version} is installed, but the files it reads weren't saved as allowed: ${e instanceof Error ? e.message : String(e)}`,
        );
    }
}
