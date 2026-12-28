import { useEffect, type ReactNode } from 'react';
import { HostSwitchToast } from '../banners/HostSwitchToast.js';
import { pairingLinkHash } from '../connection/pairing-link.js';
import { useHostSwitch } from '../hooks/useHostSwitch.js';
import { postPageProblem, reportPageProblems } from '../connection/page-problems.js';
import { pageOriginNow } from '../connection/secure-page.js';
import { usePairingGate } from '../hooks/usePairingGate.js';
import type { PairingDoor } from '../hooks/usePairing.js';
import { UnpairedPage } from './UnpairedPage.js';

export const CONNECTING_LINE = 'Connecting to your PC…';

/** The port the page was opened on: the address's own, or its scheme's default when it shows none. */
export function portOfOrigin(origin: string): string {
    const url = new URL(origin);
    if (url.port !== '') return url.port;
    return url.protocol === 'https:' ? '443' : '80';
}

/* the page's own failures, as numbers only, for the tester's problem report (REPORTS-18): started
 * once the app is let in, for an unpaired page may not ask that route */
function PageProblemReports() {
    useEffect(() => reportPageProblems(window, window.location.origin, postPageProblem), []);
    return null;
}

/** The offer to open at the .local name, made before a code is typed (PAIRING-100): a device is
 * paired at the name that keeps working when the PC's address changes. A code in the link goes
 * along in the new address's fragment alone, and nothing else does: no settings, and no cookie,
 * which belongs to this address. */
function OfferAtName(props: { heldCode: string | null; onStay: () => void }) {
    const { heldCode, onStay } = props;
    const offer = useHostSwitch(undefined, {
        hash: () => (heldCode === null ? '' : pairingLinkHash(heldCode)),
        onStay,
    });
    return (
        <HostSwitchToast
            inline
            state={offer.state}
            popUpOpen={false}
            /* nothing to await: `check` says how it went in the offer itself */
            onCheck={() => void offer.check()}
            onDismiss={offer.dismiss}
        />
    );
}

/**
 * The door of the app (PAIRING-72): the app is drawn, and so opens its connection to the PC, only
 * for a device the PC lets in. An unpaired one gets the unpaired page instead, with the app not
 * mounted, so it holds nothing of what it saw while it was paired.
 */
export function PairingGate(props: { children: (door: PairingDoor) => ReactNode }) {
    const { gate, refused, sending, spend, leave, heldCode, releaseHeld } = usePairingGate();
    switch (gate.kind) {
        case 'checking':
            return (
                <main className="fm-main no-game-steps">
                    <p className="no-game-steps-title">{CONNECTING_LINE}</p>
                </main>
            );
        case 'open':
            return (
                <>
                    <PageProblemReports />
                    {props.children({ onUnpaired: leave, mayClaim: gate.mayClaim })}
                </>
            );
        case 'unpaired': {
            const origin = pageOriginNow();
            return (
                <UnpairedPage
                    hasMain={gate.hasMain}
                    secure={origin.startsWith('https:')}
                    offer={
                        origin.startsWith('https:') ? (
                            <OfferAtName heldCode={heldCode} onStay={releaseHeld} />
                        ) : null
                    }
                    port={portOfOrigin(origin)}
                    sending={sending}
                    refused={refused}
                    /* `spend` reports its own failure under the field */
                    onSpend={digits => void spend(digits)}
                />
            );
        }
    }
}
