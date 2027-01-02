import { guard, type PluginPreview } from '@mabelguide/sdk';
import type { Fetched } from './fetch-plugin.js';
import {
    knownEntryForLink,
    latestManifestUrl,
    RepoSchema,
    type KnownEntry,
} from './known-plugins.js';

/*
 * What Add by address does with the text it is given (PLUGINS-104): a repository's address,
 * exactly `https://github.com/<owner>/<repo>` (what a plugin's QR code holds), becomes that
 * repository's manifest link; any other link stays as it is. The text is hostile: nothing here
 * fetches, and no query, fragment or credential is ever put in a link it makes.
 */

export const GITHUB_ADDRESS_SENTENCE =
    'A GitHub address is only https://github.com/<owner>/<repo>, with no name, password, query or # part.';
export const CREDENTIALS_SENTENCE = "An address with a name or a password in it isn't fetched.";

export interface ResolvedAddress {
    /** the link Mabel will fetch when the player presses Add */
    url: string;
    /** the host that sees this PC's address each time Mabel checks */
    host: string;
    /** the core's index entry whose repository this is: the plugin is the index's, not the link's */
    ours: KnownEntry | undefined;
}

/** What Add's answer carries beside the preview: the link Mabel will fetch, the host that sees this
 * PC's address at each check (Settings says so), and where the copy it replaces came from: its old
 * address when that is another one, or why it has none. `shown` is the hash Install sends back. */
export interface AddressPreview {
    preview: PluginPreview;
    fetches: {
        url: string;
        host: string;
        replacesUrl: string | null;
        /** the copy here has no address: it came with Mabel, or was kept with none recorded */
        replacesNoAddress: 'built-in' | 'unknown' | null;
    };
    shown: string;
}

/** One of ours, shown from the index with nothing fetched: the pin's version and hash. */
export const oursAsFetched = (entry: KnownEntry): Fetched => ({
    kind: 'manifest',
    url: latestManifestUrl(entry.repo),
    manifest: entry.manifest,
    bundle: { url: entry.url, sha256: entry.sha256 },
});

const REPO_PATH = /^\/([^/]+)\/([^/]+)$/;

function withOurs(url: string, host: string, index: readonly KnownEntry[]): ResolvedAddress {
    const entry = knownEntryForLink(url, index);
    return entry
        ? { url: latestManifestUrl(entry.repo), host, ours: entry }
        : { url, host, ours: undefined };
}

/** The link to fetch for `raw`, or a thrown fixed sentence. It fetches nothing. */
export function resolveAddress(raw: string, index: readonly KnownEntry[]): ResolvedAddress {
    const text = raw.trim();
    let parsed: URL;
    try {
        parsed = new URL(text);
    } catch {
        /* Reported: the route answers 409 with this sentence */
        throw new Error(`not a URL: ${text.slice(0, 200)}`);
    }
    guard(parsed.username === '' && parsed.password === '', CREDENTIALS_SENTENCE);
    if (parsed.protocol === 'https:' && parsed.hostname === 'github.com') {
        guard(
            !text.includes('?') && !text.includes('#') && parsed.port === '',
            GITHUB_ADDRESS_SENTENCE,
        );
        const [, owner, name] = REPO_PATH.exec(parsed.pathname) ?? [];
        const repo = `${owner}/${name}`;
        if (owner !== undefined && name !== undefined && RepoSchema.safeParse(repo).success)
            return withOurs(latestManifestUrl(repo), 'github.com', index);
    }
    return withOurs(parsed.href, parsed.hostname, index);
}
