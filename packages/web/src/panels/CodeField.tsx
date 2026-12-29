import { useId, useState, type ClipboardEvent, type SyntheticEvent } from 'react';
import { CODE_LENGTH, codeDigits } from '../connection/pairing-link.js';

export const CODE_HINT = 'Enter the code shown on your PC';

/* "1234 5678", as the PC shows it: two groups of four boxes */
const GROUPS = [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
];

/** The eight boxes that show what the field under them holds; the next to fill is marked. */
function Boxes(props: { digits: string }) {
    return (
        <div className="code-boxes" aria-hidden="true">
            {GROUPS.map(group => (
                <span key={group[0]} className="code-group">
                    {group.map(i => (
                        <span
                            key={i}
                            className={i === props.digits.length ? 'code-box is-next' : 'code-box'}
                        >
                            {props.digits[i]}
                        </span>
                    ))}
                </span>
            ))}
        </div>
    );
}

/* the boxes show no caret, so it stays at the end, where the marked box is; a selection (Select
 * all, to type over) is left alone */
function keepCaretAtEnd(e: SyntheticEvent<HTMLInputElement>) {
    const { selectionStart, selectionEnd, value } = e.currentTarget;
    if (selectionStart === selectionEnd && selectionEnd !== value.length)
        e.currentTarget.setSelectionRange(value.length, value.length);
}

/** Where the eight digits are entered and sent (PAIRING-131): one real field, unseen, over eight
 * drawn boxes, so pasting, a phone's number pad and its code autofill, and a screen reader all
 * work as with any field. */
export function CodeField(props: {
    sending: boolean;
    /** why the PC didn't take the last code, in the words to show */
    refused: string | null;
    onSpend: (digits: string) => void;
}) {
    const [digits, setDigits] = useState('');
    const fieldId = useId();
    const ready = digits.length === CODE_LENGTH && !props.sending;
    /* a whole code pasted takes the place of what is there, a refused one say; added at its end,
     * past the eighth digit, it would be dropped */
    const paste = (e: ClipboardEvent) => {
        const pasted = codeDigits(e.clipboardData.getData('text'));
        if (pasted.length < CODE_LENGTH) return;
        e.preventDefault();
        setDigits(pasted);
    };
    return (
        <form
            className="unpaired-form"
            onSubmit={e => {
                e.preventDefault();
                if (ready) props.onSpend(digits);
            }}
        >
            <label htmlFor={fieldId}>{CODE_HINT}</label>
            <div className="code-entry">
                <input
                    id={fieldId}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={digits}
                    onChange={e => setDigits(codeDigits(e.target.value))}
                    onPaste={paste}
                    onSelect={keepCaretAtEnd}
                />
                <Boxes digits={digits} />
            </div>
            {props.refused !== null && <p role="alert">{props.refused}</p>}
            <button type="submit" className="tool-btn unpaired-go" disabled={!ready}>
                Pair
            </button>
        </form>
    );
}
