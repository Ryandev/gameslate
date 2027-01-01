import createDebug from 'debug';
import { compareVersions, fileGrantPermissions, guard } from '@mabelguide/sdk';
import { addedHere } from '../config/permissions-here.js';
import type { FileGrants } from '../plugins/file-grants.js';
import { fetchPluginSource, githubHost, NetworkFailure, type FetchFn } from './fetch-plugin.js';
import type { InstalledPlugin } from './install-state.js';
import { latestManifestUrl, releaseZipUrl, type KnownEntry } from './known-plugins.js';

const log = createDebug('mabel:install');

/** Why a check failed, in the core's own kinds: what Settings will say comes from
 * `CHECK_FAILURE_SENTENCES`, never from a plugin's or a server's text (PLUGINS-100). */
export type CheckFailureKind = 'unreachable' | 'wrong-plugin' | 'unreadable';

export const CHECK_FAILURE_KINDS = ['unreachable', 'wrong-plugin', 'unreadable'] as const;

export const CHECK_FAILURE_SENTENCES: Readonly<Record<CheckFailureKind, string>> = {
    unreachable: "Mabel couldn't reach the plugin's page.",
    'wrong-plugin': 'The page no longer holds this plugin.',
    unreadable: "Mabel couldn't read what the plugin's page holds.",
};

/** A manifest that names another plugin than the one checked (PLUGINS-97). */
class WrongPlugin extends Error {}

const failureKindOf = (e: unknown): CheckFailureKind => {
    if (e instanceof NetworkFailure) return 'unreachable';
    if (e instanceof WrongPlugin) return 'wrong-plugin';
    return 'unreadable';
};

export interface CheckedEntry {
    entry: InstalledPlugin;
    failure: CheckFailureKind | null;
}

/** Re-reads a plugin's manifest: the record to save, with the newer version it names waiting
 * (or none), and the check's own error when it can't be read. A zip that already failed keeps
 * the error that said so (PLUGINS-09). For an index plugin (`index` given) the manifest's link
 * and the zip's address are made from the index, on GitHub's hosts only, whatever the record or
 * the manifest holds (PLUGINS-97). */
export async function checkedEntry(
    deps: { fetch: FetchFn; fileGrants: Pick<FileGrants, 'getUnaccepted'> },
    id: string,
    entry: InstalledPlugin,
    index?: KnownEntry,
): Promise<CheckedEntry> {
    const url = index ? latestManifestUrl(index.repo) : entry.url;
    try {
        const fetched = await fetchPluginSource(deps.fetch, url, index ? githubHost : undefined);
        guard(fetched.kind === 'manifest', `${url} now serves a zip`);
        const { manifest } = fetched;
        if (manifest.id !== id) throw new WrongPlugin(`${url} now serves ${manifest.id}`);
        const bundle = index
            ? {
                  url: releaseZipUrl(index.repo, id, manifest.version),
                  sha256: fetched.bundle.sha256,
              }
            : fetched.bundle;
        const newer = compareVersions(manifest.version, entry.version) > 0;
        const wants = [
            ...addedHere(entry.permissions, manifest),
            ...fileGrantPermissions(deps.fileGrants.getUnaccepted(manifest)),
        ];
        const failed = entry.failedSha256 === bundle.sha256;
        return {
            entry: {
                ...entry,
                pending: newer ? { manifest, bundle, wants } : null,
                checkError: failed ? entry.checkError : null,
            },
            failure: null,
        };
    } catch (e) {
        /* Recovered: a failed update check is logged and saved as that plugin's checkError, so
         * the player sees it; its kind goes to the daily check's record */
        const said = e instanceof Error ? e.message : String(e);
        log('update check for %s failed: %s', id, said);
        const failure = failureKindOf(e);
        /* an index plugin's failure is said in the core's words, never a plugin's or a server's text */
        const shown = index ? CHECK_FAILURE_SENTENCES[failure] : said;
        return { entry: { ...entry, checkError: shown }, failure };
    }
}
