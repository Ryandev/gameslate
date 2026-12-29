import createDebug from 'debug';
import { compareVersions, fileGrantPermissions, guard } from '@gameslate/sdk';
import { addedHere } from '../config/permissions-here.js';
import type { FileGrants } from '../plugins/file-grants.js';
import { fetchPluginSource, type FetchFn } from './fetch-plugin.js';
import type { InstalledPlugin } from './install-state.js';

const log = createDebug('gameslate:install');

/** Re-reads a plugin's manifest URL: the record to save, with the newer version it names waiting
 * (or none), and the check's own error when the URL can't be read. A zip that already failed
 * keeps the error that said so (PLUGINS-09). */
export async function checkedEntry(
    deps: { fetch: FetchFn; fileGrants: Pick<FileGrants, 'getUnaccepted'> },
    id: string,
    entry: InstalledPlugin,
): Promise<InstalledPlugin> {
    try {
        const fetched = await fetchPluginSource(deps.fetch, entry.url);
        guard(fetched.kind === 'manifest', `${entry.url} now serves a zip`);
        const { manifest } = fetched;
        guard(manifest.id === id, `${entry.url} now serves ${manifest.id}`);
        const newer = compareVersions(manifest.version, entry.version) > 0;
        const wants = [
            ...addedHere(entry.permissions, manifest),
            ...fileGrantPermissions(deps.fileGrants.getUnaccepted(manifest)),
        ];
        const failed = entry.failedSha256 === fetched.bundle.sha256;
        return {
            ...entry,
            pending: newer ? { manifest, bundle: fetched.bundle, wants } : null,
            checkError: failed ? entry.checkError : null,
        };
    } catch (e) {
        /* Recovered: a failed update check is logged and saved as that plugin's checkError, so
         * the player sees it */
        const said = e instanceof Error ? e.message : String(e);
        log('update check for %s failed: %s', id, said);
        return { ...entry, checkError: said };
    }
}
