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
