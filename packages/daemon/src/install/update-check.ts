import createDebug from 'debug';
import {
    compareVersions,
    fileGrantPermissions,
    guard,
    PLUGIN_CHECK_FAILURE_WORDS,
    type PluginManifest,
} from '@mabelguide/sdk';
import { addedHere } from '../config/permissions-here.js';
import type { FileGrants } from '../plugins/file-grants.js';
import {
    fetchPluginSource,
    guardHost,
    hostsOfLink,
    NetworkFailure,
    type FetchFn,
} from './fetch-plugin.js';
import type { InstalledPlugin } from './install-state.js';
import {
    takenBackFor,
    latestManifestUrl,
    pinIsNewer,
    releaseZipUrl,
    type KnownEntry,
} from './known-plugins.js';

const log = createDebug('mabel:install');

/** Why a check failed, in the core's own kinds: what Settings will say comes from
 * `CHECK_FAILURE_SENTENCES`, never from a plugin's or a server's text (PLUGINS-100). */
export type CheckFailureKind = 'unreachable' | 'wrong-plugin' | 'unreadable';

export const CHECK_FAILURE_KINDS = ['unreachable', 'wrong-plugin', 'unreadable'] as const;

export const CHECK_FAILURE_SENTENCES: Readonly<Record<CheckFailureKind, string>> =
    PLUGIN_CHECK_FAILURE_WORDS;

/** A manifest that names another plugin than the one checked (PLUGINS-97). */
class WrongPlugin extends Error {}

const failureKindOf = (e: unknown): CheckFailureKind => {
    if (e instanceof NetworkFailure) return 'unreachable';
    if (e instanceof WrongPlugin) return 'wrong-plugin';
    return 'unreadable';
};

/** How long an update that asks for nothing new waits before it installs by itself (PLUGINS-101). */
export const UPDATE_WAIT_MS = 24 * 60 * 60 * 1000;

export interface CheckedEntry {
    entry: InstalledPlugin;
    failure: CheckFailureKind | null;
}

/** The day's wait of a zip just named by a check (PLUGINS-101): counted from the first check that
 * named this sha256, and out once a check a day or more later names it again. Another sha256 starts
 * it again; a first-seen time ahead of the clock does too. The first check after the player's own
 * install has no wait (PLUGINS-98). */
function waitOf(
    entry: InstalledPlugin,
    sha256: string,
    now: number,
    takeAtOnce: boolean,
): { firstSeenAt: number; waitedOut: boolean } {
    const before = entry.pending;
    const same = before?.bundle.sha256 === sha256 ? before : null;
    const seen = same?.firstSeenAt ?? null;
    const firstSeenAt = seen !== null && seen <= now ? seen : now;
    return {
        firstSeenAt,
        waitedOut: takeAtOnce || same?.waitedOut === true || now - firstSeenAt >= UPDATE_WAIT_MS,
    };
}

/** Re-reads a plugin's manifest: the record to save, with the newer version it names waiting
 * (or none), and the check's own error when it can't be read. A zip that already failed keeps
 * the error that said so (PLUGINS-09). For an index plugin (`index` given) the manifest's link
 * and the zip's address are made from the index, on GitHub's hosts only, whatever the record or
 * the manifest holds (PLUGINS-97). */
export async function checkedEntry(
    deps: { fetch: FetchFn; fileGrants: Pick<FileGrants, 'getAsked'>; now: () => number },
    id: string,
    entry: InstalledPlugin,
    {
        index,
        takeAtOnce = false,
        withdrawnBy,
        installed,
    }: {
        /** the manifest of the installed version: the file lines it pairs are not asked again (FILES-10) */
        installed?: PluginManifest;
        /** the index's entry of an index plugin */
        index?: KnownEntry;
        /** the player installed this plugin themselves and it has not been checked yet (PLUGINS-98) */
        takeAtOnce?: boolean;
        /** the index's entry for this id, whatever kind the plugin is: what it takes back is never offered */
        withdrawnBy?: KnownEntry;
    } = {},
): Promise<CheckedEntry> {
    const url = index ? latestManifestUrl(index.repo) : entry.url;
    try {
        /* an index plugin's link is on github.com, as the core made it */
        const hostOk = hostsOfLink(url);
        const fetched = await fetchPluginSource(deps.fetch, url, hostOk);
        guard(fetched.kind === 'manifest', `${url} now serves a zip`);
        const { manifest } = fetched;
        if (manifest.id !== id) throw new WrongPlugin(`${url} now serves ${manifest.id}`);
        const bundle = index
            ? {
                  url: releaseZipUrl(index.repo, id, manifest.version),
                  sha256: fetched.bundle.sha256,
              }
            : fetched.bundle;
        /* said at the check, not first when the zip is asked for */
        guardHost(bundle.url, url, hostOk);
        /* a version or zip the index takes back is never offered (PLUGINS-99) */
        const taken = takenBackFor(entry.kind, withdrawnBy ?? index, {
            version: manifest.version,
            sha256: bundle.sha256,
        });
        const newer = !taken && compareVersions(manifest.version, entry.version) > 0;
        const wants = [
            ...addedHere(entry.permissions, manifest),
            ...fileGrantPermissions(deps.fileGrants.getAsked(manifest, installed)),
        ];
        const failed = entry.failedSha256 === bundle.sha256;
        return {
            entry: {
                ...entry,
                pending: newer
                    ? {
                          manifest,
                          bundle,
                          wants,
                          ...waitOf(entry, bundle.sha256, deps.now(), takeAtOnce),
                      }
                    : null,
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

/** A plugin kept at this Mabel's pin (PLUGINS-102): the pin waits as its update when it is newer
 * than what is installed, with what it adds; nothing is asked on the network. */
export function pinnedEntry(
    deps: { fileGrants: Pick<FileGrants, 'getAsked'> },
    entry: InstalledPlugin,
    pin: KnownEntry,
    installed: PluginManifest | undefined,
): InstalledPlugin {
    if (!pinIsNewer(pin, entry.version)) return { ...entry, pending: null };
    const wants = [
        ...addedHere(entry.permissions, pin.manifest),
        ...fileGrantPermissions(deps.fileGrants.getAsked(pin.manifest, installed)),
    ];
    const bundle = { url: pin.url, sha256: pin.sha256 };
    /* Mabel's own pin has waited as long as a release needs: it carries no first-seen day */
    const pending = { manifest: pin.manifest, bundle, wants, firstSeenAt: 0, waitedOut: true };
    return { ...entry, pending };
}
