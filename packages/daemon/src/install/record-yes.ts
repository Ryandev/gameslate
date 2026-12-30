import type { PluginManifest } from '@mabelguide/sdk';
import type { FileGrants } from '../plugins/file-grants.js';

/** The yes to an installed version's files; one that can't be saved (checked before the swap, so
 * a disk that filled since) leaves the version in use and says so, its builds held until a Review
 * (FILES-09). */
export function recordYes(grants: Pick<FileGrants, 'acceptAll'>, manifest: PluginManifest): void {
    try {
        grants.acceptAll(manifest);
    } catch (e) {
        throw new Error(
            `${manifest.id} ${manifest.version} is installed, but the files it reads weren't saved as allowed: ${e instanceof Error ? e.message : String(e)}`,
        );
    }
}
