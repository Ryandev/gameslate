/* What Settings → Updates says (docs/specs/updates.md, UPDATES-19): each outcome in the core's own
 * words, from a closed list; a download's text is never shown but the signed notes, as text. */
import type { UpdateFailure, UpdateRefusal, UpdateStatus } from '@gameslate/sdk';

export const REFUSAL_WORDS: Record<UpdateRefusal, string> = {
    'statement-signature': "the release key statement isn't signed by GameSlate's root key",
    'statement-invalid': "the release key statement isn't valid",
    'statement-older': 'the release key statement is older than one this PC has seen',
    'statement-expired': 'the release key statement has expired',
    'no-release-key': 'the release key was withdrawn',
    'manifest-signature': "the release isn't signed by the current release key",
    'manifest-invalid': "the release's list of files isn't valid",
    'older-version': 'the release is older than the version installed',
    'zip-mismatch': "the download isn't the file the release signed",
    'files-mismatch': "the files in the download aren't the ones the release signed",
    'plugins-mismatch': "the plugins in the download aren't the ones the release pins",
    'wrong-host': 'a download was sent somewhere other than GitHub',
    'too-large': 'a download was larger than allowed',
};

const FAILURE_WORDS: Record<UpdateFailure, string> = {
    unreachable: "The check couldn't reach GitHub. It tries again later.",
    disk: "The update couldn't be written to this PC's disk.",
    internal: 'The check failed inside GameSlate: its window says why. It tries again later.',
};

/** The status line under the switch. */
export function statusWords(status: UpdateStatus): string {
    switch (status.kind) {
        case 'no-key':
            return 'Updates are off: this build has no update key.';
        case 'state-unreadable':
            return "Updates are off: the update record can't be read (update\\state.json in GameSlate's folder).";
        case 'not-checked':
            return 'Not checked yet.';
        case 'checking':
            return 'Checking…';
        case 'up-to-date':
            return 'Up to date.';
        case 'available':
            return `GameSlate ${status.version} is available.`;
        case 'ready':
            return `GameSlate ${status.version} is ready. It installs when no game is being read, or now with Install now.`;
        case 'needs-yes':
            return `GameSlate ${status.version} needs your yes: these plugins ask for more.`;
        case 'discarded':
            return `Updates are off, so the downloaded GameSlate ${status.version} was discarded. Nothing will install.`;
        case 'install-failed':
            return `GameSlate ${status.version} didn't install, so this PC still runs the version before it. Close any window open in GameSlate's folder, then tap Install now.`;
        case 'put-back':
            return status.version === null
                ? "An update didn't start, so the version before it was put back. Updates were turned off so it doesn't install again."
                : `GameSlate ${status.version} didn't start, so the version before it was put back. It won't install by itself again: Install now tries it again.`;
        case 'refused':
            return `Update refused: ${REFUSAL_WORDS[status.reason]}. Nothing was installed.`;
        case 'failed':
            return FAILURE_WORDS[status.reason];
    }
}

/** Whether the updater can be used at all (a key, a readable record). */
export const updatesUsable = (status: UpdateStatus): boolean =>
    status.kind !== 'no-key' && status.kind !== 'state-unreadable';

/** A status that says something went wrong: drawn as a warning. */
export const isWarning = (status: UpdateStatus): boolean =>
    status.kind === 'refused' ||
    status.kind === 'failed' ||
    status.kind === 'install-failed' ||
    status.kind === 'put-back' ||
    status.kind === 'state-unreadable';

/** The closed card's badge: only a state that wants the tester, else none. */
export function updateBadge(status: UpdateStatus): string | undefined {
    switch (status.kind) {
        case 'needs-yes':
            return 'Needs your yes';
        case 'ready':
            return 'Ready';
        case 'install-failed':
        case 'failed':
            return 'Failed';
        case 'put-back':
            return 'Put back';
        case 'refused':
            return 'Refused';
        case 'available':
        case 'checking':
        case 'discarded':
        case 'no-key':
        case 'not-checked':
        case 'state-unreadable':
        case 'up-to-date':
            return undefined;
    }
}
