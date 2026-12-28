import type { ReactNode } from 'react';
import { pageOriginNow } from '../connection/secure-page.js';
import { usePairingGate } from '../hooks/usePairingGate.js';
import { UnpairedPage } from './UnpairedPage.js';

/**
 * The door of the app (PAIRING-72): the app is drawn, and so opens its connection to the PC, only
 * for a device the PC lets in. An unpaired one gets the unpaired page instead, with the app not
 * mounted, so it holds nothing of what it saw while it was paired.
 */
export function PairingGate(props: { children: (leave: (hasMain: boolean) => void) => ReactNode }) {
    const { gate, refused, sending, spend, leave } = usePairingGate();
    switch (gate.kind) {
        case 'checking':
            return null;
        case 'open':
            return <>{props.children(leave)}</>;
        case 'unpaired':
            return (
                <UnpairedPage
                    hasMain={gate.hasMain}
                    secure={pageOriginNow().startsWith('https:')}
                    port={window.location.port}
                    sending={sending}
                    refused={refused}
                    /* `spend` reports its own failure under the field */
                    onSpend={digits => void spend(digits)}
                />
            );
    }
}
