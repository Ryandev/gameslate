import type { HostSwitchState } from '../hooks/useHostSwitch.js';
import { IconClose } from '../icons.js';

/**
 * The offer to move to the .local name, and how the check went: at the top, over the bar's tabs,
 * until it's dismissed or acted on (SHELL-21). Nothing when hidden, and nothing while a pop-up
 * (the spoiler question, adding a guide) is open: it waits for it to close (SHELL-22).
 */
export function HostSwitchToast({
    state,
    popUpOpen,
    onCheck,
    onDismiss,
    inline = false,
}: {
    state: HostSwitchState;
    popUpOpen: boolean;
    onCheck: () => void;
    onDismiss: () => void;
    /** drawn in the page's own flow, at its top, where there is no bar to lie over (SHELL-21) */
    inline?: boolean;
}) {
    const box = inline ? 'host-switch-toast is-inline' : 'host-switch-toast';
    if (state.kind === 'hidden' || popUpOpen) return null;
    const close = (
        <button
            type="button"
            className="host-switch-close"
            aria-label="Dismiss"
            onClick={onDismiss}
        >
            <IconClose size={18} />
        </button>
    );
    switch (state.kind) {
        case 'offer':
            return (
                <div className={box} role="region" aria-label="Open by name">
                    <p>
                        Open Mabel at <strong>{state.names[0]}</strong>? It keeps working if the IP
                        address changes. Your browser may ask for permission to find devices on your
                        network.
                    </p>
                    <button type="button" className="host-switch-check" onClick={onCheck}>
                        Check
                    </button>
                    {close}
                </div>
            );
        case 'checking':
            return (
                <div className={box} role="status">
                    <p>Looking for {state.names[0]}…</p>
                </div>
            );
        case 'found':
            return (
                <div className={box} role="status">
                    <p>Found it, switching…</p>
                </div>
            );
        case 'unreachable':
            return (
                <div className={box} role="status">
                    <p>
                        {state.names[0]} isn't reachable from this device. Staying on the IP
                        address.
                    </p>
                    {close}
                </div>
            );
    }
}
