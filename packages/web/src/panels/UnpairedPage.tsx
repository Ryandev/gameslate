import type { ReactNode } from 'react';
import { PRODUCT_NAME } from '../brand.js';
import { reloadDocument } from '../connection/reload-document.js';
import { CodeField } from './CodeField.js';
import { DoorPage } from './DoorPage.js';
import { PairingHelp } from './PairingHelp.js';

/*
 * The one page an unpaired device is shown, and the page a Home Screen icon opens (PAIRING-72):
 * the code field, the help under it, and nothing of the player's: no bar, no tabs, no
 * Settings. Every word is the core's own, never a plugin's or the PC's state.
 */

export const NEEDS_HTTPS_LINE = 'Open this page at its secure address to type a code.';
export const WAS_RESET_LINE =
    'GameSlate was reset. Reload this page to make this device the primary device.';

export function UnpairedPage(props: {
    /** false: GameSlate has no primary device, so it was reset (PAIRING-73) */
    hasMain: boolean;
    /** the page is https: only there may a code be typed */
    secure: boolean;
    /** the port the page was opened on */
    port: string;
    /** the offer to open at the .local name (PAIRING-100), above the code field */
    offer?: ReactNode;
    sending: boolean;
    refused: string | null;
    onSpend: (digits: string) => void;
}) {
    /* after a reset only the reset line and its button belong here: no code to get, no help */
    if (!props.hasMain)
        return (
            <DoorPage>
                <p className="no-game-steps-title">{WAS_RESET_LINE}</p>
                <button type="button" className="tool-btn unpaired-go" onClick={reloadDocument}>
                    Reload
                </button>
            </DoorPage>
        );
    return (
        <DoorPage>
            <header className="unpaired-head">
                <img src="/icon.svg" alt="" width={56} height={56} />
                <span className="unpaired-name">{PRODUCT_NAME}</span>
                <h1 className="unpaired-title">Pair this device</h1>
            </header>
            {props.offer}
            {props.secure ? (
                <CodeField
                    sending={props.sending}
                    refused={props.refused}
                    onSpend={props.onSpend}
                />
            ) : (
                <p className="no-game-steps-title">{NEEDS_HTTPS_LINE}</p>
            )}
            <PairingHelp port={props.port} canType={props.secure} />
        </DoorPage>
    );
}
