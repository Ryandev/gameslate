import type { UpdatesResponse } from './updates-schema.js';

/*
 * What the PC's updater tells Settings → Updates (docs/specs/updates.md). Every outcome is one of
 * a closed list the page words itself (UPDATES-19): nothing a download said is shown but the
 * signed manifest's release notes, as plain text.
 */

/** Why a check refused what it fetched: a check failed, so nothing was installed. */
export const UPDATE_REFUSALS = [
    'statement-signature',
    'statement-invalid',
    'statement-older',
    'statement-expired',
    'no-release-key',
    'manifest-signature',
    'manifest-invalid',
    'older-version',
    'zip-mismatch',
    'files-mismatch',
    'plugins-mismatch',
    'wrong-host',
    'too-large',
] as const;

/** Why a check couldn't finish, with nothing wrong in what it fetched: the network, writing to
 * the disk, or anything else (`internal`, said in Mabel's window). */
export const UPDATE_FAILURES = ['unreachable', 'disk', 'internal'] as const;

/** The release notes: plain text from the signed manifest. */
export const MAX_RELEASE_NOTES_CHARS = 4000;

/** A plugin in a new build that asks for more than the installed build's copy did
 * (UPDATES-14): its permissions in the cog's words. */
/** The bounds of one plugin's ask: the daemon clips a longer name or label and folds the rest
 * of a longer list into "and N more", so a release it can read can always be shown. */
export const ASK_NAME_MAX_CHARS = 200;
export const ASK_WANT_MAX_CHARS = 500;
export const ASK_WANTS_MAX = 200;
/* the update manifest's own cap on plugins */
export const ASKING_PLUGINS_MAX = 200;
/** The PC's updater, as Settings → Updates shows it. */
export type UpdaterView = Extract<UpdatesResponse, { updater: true }>;
