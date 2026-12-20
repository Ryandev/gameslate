import { IconClose } from '../icons.js';

/** Why a pairing link paired nothing, at the top of every page until it's dismissed or a later
 * code pairs (PAIRING-42). Nothing when there is no refusal. */
export function PairingRefusedBanner({
    reason,
    onDismiss,
}: {
    reason: string | null;
    onDismiss: () => void;
}) {
    if (reason === null) return null;
    return (
        <div className="unsupported-game pairing-refused" role="alert">
            <p>{reason}</p>
            <button
                type="button"
                className="pairing-refused-close"
                aria-label="Dismiss"
                onClick={onDismiss}
            >
                <IconClose size={16} />
            </button>
        </div>
    );
}
