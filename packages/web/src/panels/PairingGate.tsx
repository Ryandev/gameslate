import { useEffect, type ReactNode } from 'react';
import { useHostSwitch } from '../hooks/useHostSwitch.js';
import { postPageProblem, reportPageProblems } from '../connection/page-problems.js';
import { pageOriginNow } from '../connection/secure-page.js';
import { usePairingGate } from '../hooks/usePairingGate.js';
import type { PairingDoor } from '../hooks/usePairing.js';
import { DoorPage } from './DoorPage.js';
import { UnpairedPage, WasResetPage } from './UnpairedPage.js';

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

const Connecting = () => (
    <DoorPage>
        <p className="no-game-steps-title">{CONNECTING_LINE}</p>
    </DoorPage>
);

/** The page an unpaired device is shown. Opened at an IP address it first looks for the PC's .local
 * name, still under the line the door opened with, and is then drawn once, with the name to
 * recommend or without: nothing moves under a finger, and no code is half typed when an offer
 * comes (PAIRING-100). A device is so paired at the name that keeps working when the PC's address
 * changes. */
function Unpaired(props: {
    linkHadCode: boolean;
    sending: boolean;
    refused: string | null;
    onSpend: (digits: string) => void;
}) {
    const { sending, refused, onSpend } = props;
    const origin = pageOriginNow();
    const secure = origin.startsWith('https:');
    const { state, open, stay } = useHostSwitch({ may: secure && !props.linkHadCode, sending });
    if (state.kind === 'looking') return <Connecting />;
    return (
        <UnpairedPage
            secure={secure}
            offer={state.kind === 'found' ? { name: state.name, onOpen: open, onStay: stay } : null}
            port={portOfOrigin(origin)}
            sending={sending}
            refused={refused}
            onSpend={onSpend}
        />
    );
}

/**
 * The door of the app (PAIRING-72): the app is drawn, and so opens its connection to the PC, only
 * for a device the PC lets in. An unpaired one gets the unpaired page instead, with the app not
 * mounted, so it holds nothing of what it saw while it was paired.
 */
export function PairingGate(props: { children: (door: PairingDoor) => ReactNode }) {
    const { gate, refused, sending, spend, leave, linkHadCode } = usePairingGate();
    switch (gate.kind) {
        case 'checking':
            return <Connecting />;
        case 'open':
            return (
                <>
                    <PageProblemReports />
                    {props.children({ onUnpaired: leave, mayClaim: gate.mayClaim })}
                </>
            );
        case 'unpaired':
            if (!gate.hasMain) return <WasResetPage />;
            return (
                <Unpaired
                    linkHadCode={linkHadCode}
                    sending={sending}
                    refused={refused}
                    /* `spend` reports its own failure under the field */
                    onSpend={digits => void spend(digits)}
                />
            );
    }
}
