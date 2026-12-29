import { useId, useState, type ReactNode } from 'react';
import { PRODUCT_NAME } from '../brand.js';
import { typedCodeDigits } from '../connection/pairing-link.js';
import { reloadDocument } from '../connection/reload-document.js';

/*
 * The one page an unpaired device is shown, and the page a Home Screen icon opens (PAIRING-72):
 * the code field first, the steps under it, and nothing of the player's: no bar, no tabs, no
 * Settings. Every word is the core's own, never a plugin's or the PC's state.
 */

export const NOT_PAIRED_LINE = "This device isn't paired. Type the code from the PC:";
export const NEEDS_HTTPS_LINE = 'Open this page at its secure address to type a code.';
export const WAS_RESET_LINE =
    'GameSlate was reset. Reload this page to make this device the main device.';
export const TURN_OFF_LINE =
    'To turn sharing off, use GameSlate on the PC or a paired device (Settings → Share with another device).';
export const LOST_MAIN_LINE =
    'A Home Screen icon deleted and added again is a new device: pair it again with a code from the PC. If the lost one was your main device, choose Make main beside the new one on the PC.';
export const WRONG_SHAPE_LINE = 'Type the eight digits shown on the PC.';

/** Where the PC's own browser opens GameSlate: that address is the PC, any other is a device on
 * the network (PAIRING-73). The PC serves http and https on one port, so the page's own port is
 * the answer (its scheme's default when the address shows none). */
const onThePcLine = (port: string): string => `On the PC itself, open http://localhost:${port}/`;

const GETTING_A_CODE =
    'To get a code: on the PC, choose Settings → Share with another device → Add a device, then scan its code or type the short code here.';

function CodeField(props: {
    secure: boolean;
    sending: boolean;
    refused: string | null;
    onSpend: (digits: string) => void;
}) {
    const [typed, setTyped] = useState('');
    const fieldId = useId();
    const [shapeWrong, setShapeWrong] = useState(false);
    if (!props.secure) return <p className="no-game-steps-title">{NEEDS_HTTPS_LINE}</p>;
    const send = () => {
        const digits = typedCodeDigits(typed);
        setShapeWrong(digits === null);
        if (digits !== null) props.onSpend(digits);
    };
    return (
        <form
            className="unpaired-form"
            onSubmit={e => {
                e.preventDefault();
                send();
            }}
        >
            <label htmlFor={fieldId} className="no-game-steps-title">
                {NOT_PAIRED_LINE}
            </label>
            <input
                id={fieldId}
                className="unpaired-field"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="1234 5678"
                value={typed}
                onChange={e => setTyped(e.target.value)}
            />
            <button type="submit" className="tool-btn unpaired-go" disabled={props.sending}>
                Pair this device
            </button>
            {shapeWrong && <p role="alert">{WRONG_SHAPE_LINE}</p>}
            {props.refused !== null && <p role="alert">{props.refused}</p>}
        </form>
    );
}

export function UnpairedPage(props: {
    /** false: GameSlate has no main device, so it was reset (PAIRING-73) */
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
    /* after a reset only the reset line and its button belong here: no code to get, nothing to turn off */
    if (!props.hasMain)
        return (
            <main className="fm-main no-game-steps">
                <p className="no-game-steps-title">{WAS_RESET_LINE}</p>
                <button type="button" onClick={reloadDocument}>
                    Reload
                </button>
            </main>
        );
    return (
        <main className="fm-main no-game-steps">
            <header className="unpaired-head">
                <img src="/icon.svg" alt="" width={40} height={40} />
                <span className="unpaired-name">{PRODUCT_NAME}</span>
                <h1 className="unpaired-title">Pair this device</h1>
            </header>
            {props.offer}
            <CodeField
                secure={props.secure}
                sending={props.sending}
                refused={props.refused}
                onSpend={props.onSpend}
            />
            <ol className="no-game-steps-list unpaired-steps">
                <li>{GETTING_A_CODE}</li>
                <li>{onThePcLine(props.port)}</li>
                <li>{TURN_OFF_LINE}</li>
                <li>{LOST_MAIN_LINE}</li>
            </ol>
        </main>
    );
}
