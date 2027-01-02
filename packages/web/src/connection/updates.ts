/* What Settings → Updates says (docs/specs/updates.md, UPDATES-19): each outcome in the core's own
 * words, from a closed list; a download's text is never shown but the signed notes, as text. */
import type { UpdateFailure, UpdateRefusal, UpdateStatus } from '@mabelguide/sdk';

export const REFUSAL_WORDS: Record<UpdateRefusal, string> = {
    'statement-signature': "the release key statement isn't signed by Mabel's root key",
    'statement-invalid': "the release key statement isn't valid",
    'statement-older': 'the release key statement is older than one Mabel has seen',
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

/* no "PC" (UPDATES-47); `internal` is said in Mabel's window on Windows only, which Linux has none of */
export const FAILURE_WORDS: Record<UpdateFailure, string> = {
    unreachable: "The check couldn't reach GitHub. It tries again later.",
    disk: "The update couldn't be written to the disk.",
    internal: 'The check failed inside Mabel.',
};

/* with the switch off nothing tries again by itself (UPDATES-43) */
const LATER = 'It tries again later.';
const BY_HAND = 'Press Check now to try again.';

/** The same on Windows, where `internal` also says where to look: Linux has no such window. */
export function windowsFailureWords(reason: UpdateFailure, isOn: boolean): string {
    const again = isOn ? LATER : BY_HAND;
    switch (reason) {
        case 'unreachable':
            return `The check couldn't reach GitHub. ${again}`;
        case 'disk':
            return `${FAILURE_WORDS.disk} ${BY_HAND}`;
        case 'internal':
            return `${FAILURE_WORDS.internal} Its window says why. ${again}`;
    }
}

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
