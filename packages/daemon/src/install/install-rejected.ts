import type { PluginManifest } from '@gameslate/sdk';
import type { InstalledPlugin } from './install-state.js';

/*
 * A version that was downloaded whole, with the hash it was published under, and then failed
 * GameSlate's checks or didn't load (PLUGINS-09). The words the player reads are fixed here, never
 * the plugin's own: what a failed check or a plugin's code said (it may carry what the plugin read,
 * security-design.md) goes to the PC's log only.
 */

export type RejectedKind = 'unreadable' | 'checks' | 'load';

const REASONS: Record<RejectedKind, string> = {
    unreadable: "the download isn't a readable plugin",
    checks: "it didn't pass GameSlate's checks",
    load: "it didn't load",
};

export interface Rejection {
    kind: RejectedKind;
    /** the version the zip or its published manifest names; null when neither was readable */
    version: string | null;
    /** what the check or the plugin said: for the log, never shown */
    detail: string;
    /** the plugin it was for, when the zip or its published manifest said */
    id: string | null;
    /** whether the fault is of the zip's bytes, so that its hash is not tried again (PLUGINS-38);
     * false for what is this PC's: another plugin provides the game, a core that can't take it */
    ofBytes: boolean;
}

export class RejectedVersion extends Error {
    constructor(
        readonly rejection: Rejection,
        /** the words once the working version is known (`rejectionText`) */
        shown?: string,
    ) {
        super(shown ?? rejectionText(rejection, null));
        this.name = 'RejectedVersion';
    }
}

/** "<version> couldn't be installed: <the reason>, <the working version> is still in use". */
export function rejectionText(
    rejected: Pick<Rejection, 'kind' | 'version'>,
    working: string | null,
): string {
    const still = working === null ? '' : `, ${working} is still in use`;
    return `${rejected.version ?? 'This version'} couldn't be installed: ${REASONS[rejected.kind]}${still}`;
}

/**
 * Where a rejected zip is written down (PLUGINS-36, 43): at the plugin its published manifest
 * names, with that manifest's version, or the id the zip says when there is none (a zip added by
 * its own URL); in both cases only at a record that came from that same URL, never another
 * plugin's. The zip's hash is kept only for a fault of its bytes (PLUGINS-38).
 */
export function chargeRejection(
    e: RejectedVersion,
    from: {
        sha256: string;
        published: PluginManifest | null;
        url: string;
        find: (id: string) => InstalledPlugin | undefined;
    },
): { error: RejectedVersion; save: { id: string; entry: InstalledPlugin } | null } {
    const id = from.published?.id ?? e.rejection.id;
    const entry = id === null ? undefined : from.find(id);
    /* the same URL, with a published manifest or without: another URL's manifest may claim any id */
    const own = entry !== undefined && entry.url === from.url;
    const rejection = {
        ...e.rejection,
        id,
        version: from.published?.version ?? e.rejection.version,
    };
    const text = rejectionText(rejection, own ? entry.version : null);
    const error = new RejectedVersion(rejection, text);
    if (id === null || !own) return { error, save: null };
    const failedSha256 = rejection.ofBytes ? from.sha256 : entry.failedSha256;
    return { error, save: { id, entry: { ...entry, failedSha256, checkError: text } } };
}
