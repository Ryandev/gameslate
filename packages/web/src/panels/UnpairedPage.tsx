import { useRef } from 'react';
import { PRODUCT_NAME } from '../brand.js';
import { reloadDocument } from '../connection/reload-document.js';
import { CodeField } from './CodeField.js';
import { DoorPage } from './DoorPage.js';
import { NameOffer } from './NameOffer.js';
import { PairingHelp } from './PairingHelp.js';

/*
 * The one page an unpaired device is shown, and the page a Home Screen icon opens (PAIRING-72):
 * the code field, the help under it, and nothing of the player's: no bar, no tabs, no
 * Settings. Every word is the core's own, never a plugin's or the PC's state.
 */

export const NEEDS_HTTPS_LINE = 'Open this page at its secure address to type a code.';
export const WAS_RESET_LINE =
    'Mabel was reset. Reload this page to make this device the primary device.';

/** Mabel has no primary device, so it was reset (PAIRING-73): only that line and its button belong
 * here, with no code to get and no help. */
export function WasResetPage() {
    return (
        <DoorPage>
            <p className="no-game-steps-title">{WAS_RESET_LINE}</p>
            <button type="button" className="tool-btn unpaired-go" onClick={reloadDocument}>
                Reload
            </button>
        </DoorPage>
    );
}

export function UnpairedPage(props: {
    /** the page is https: only there may a code be typed */
    secure: boolean;
    /** the port the page was opened on */
    port: string;
    /** the .local name to recommend above the code field (PAIRING-100), or null */
    offer: { name: string; onOpen: () => void; onStay: () => void } | null;
    sending: boolean;
    refused: string | null;
    onSpend: (digits: string) => void;
}) {
    const field = useRef<HTMLInputElement>(null);
    const { offer } = props;
    return (
        <DoorPage>
            <header className="unpaired-head">
                <img src="/icon.svg" alt="" width={56} height={56} />
                <span className="unpaired-name">{PRODUCT_NAME}</span>
                <h1 className="unpaired-title">Pair this device</h1>
            </header>
            {offer !== null && (
                <NameOffer
                    name={offer.name}
                    sending={props.sending}
                    onOpen={offer.onOpen}
                    onStay={() => {
                        /* the button pressed goes, so the focus moves on to what it was for, within
                         * the press: a phone brings up its keys for no other */
                        field.current?.focus();
                        offer.onStay();
                    }}
                />
            )}
            {props.secure ? (
                <CodeField
                    sending={props.sending}
                    refused={props.refused}
                    onSpend={props.onSpend}
                    field={field}
                />
            ) : (
                <p className="no-game-steps-title">{NEEDS_HTTPS_LINE}</p>
            )}
            <PairingHelp port={props.port} canType={props.secure} />
        </DoorPage>
    );
}
