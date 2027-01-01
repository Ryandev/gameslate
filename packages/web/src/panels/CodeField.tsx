import {
    useId,
    useRef,
    useState,
    type ChangeEvent,
    type ClipboardEvent,
    type MouseEvent,
    type RefObject,
} from 'react';
import { CODE_LENGTH, codeDigits } from '../connection/pairing-link.js';

export const CODE_HINT = 'Enter the code shown on your PC';

/* "1234 5678", as the PC shows it: two groups of four boxes */
const GROUPS = [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
];

/** The eight boxes that show what the field over them holds; `marked` is where a key would land. */
function Boxes(props: { digits: string; marked: number; row: RefObject<HTMLDivElement | null> }) {
    return (
        <div className="code-boxes" aria-hidden="true" ref={props.row}>
            {GROUPS.map(group => (
                <span key={group[0]} className="code-group">
                    {group.map(i => (
                        <span
                            key={i}
                            className={i === props.marked ? 'code-box is-marked' : 'code-box'}
                        >
                            {props.digits[i]}
                        </span>
                    ))}
                </span>
            ))}
        </div>
    );
}

/** The field's text and selection. The boxes show no caret, so it is kept at the end, or on the
 * one digit a tap picked to retype. */
function useCodeText() {
    const [text, setText] = useState('');
    const [picked, setPicked] = useState<number | null>(null);
    /* a keyboard that builds its digits up (a full-width one) is left alone until it is done */
    const composing = useRef(false);
    const digits = codeDigits(text);
    const become = (next: string) => {
        setText(composing.current ? next : codeDigits(next));
        setPicked(null);
    };
    const pick = (field: HTMLInputElement, box: number) => {
        if (composing.current || box < 0 || box >= digits.length) return;
        field.setSelectionRange(box, box + 1);
        setPicked(box);
    };
    /* a wider selection (Select all, to type over) is left as it is */
    const settle = (field: HTMLInputElement) => {
        if (composing.current) return;
        const { selectionStart: from, selectionEnd: to, value } = field;
        setPicked(from !== null && to === from + 1 ? from : null);
        if (from === to && to !== value.length) field.setSelectionRange(value.length, value.length);
    };
    return {
        text,
        digits,
        marked: picked ?? Math.min(digits.length, CODE_LENGTH - 1),
        become,
        pick,
        settle,
        composing,
    };
}

/** Where the eight digits are entered and sent (PAIRING-131): one real field, its text unseen, over
 * eight drawn boxes, so pasting, a phone's number pad and its code autofill, and a screen reader
 * all work as with any field. */
export function CodeField(props: {
    sending: boolean;
    /** why the PC didn't take the last code, in the words to show */
    refused: string | null;
    onSpend: (digits: string) => void;
    /** the real field, for the page to put the focus on */
    field: RefObject<HTMLInputElement | null>;
}) {
    const code = useCodeText();
    const fieldId = useId();
    const row = useRef<HTMLDivElement>(null);
    const ready = code.digits.length === CODE_LENGTH && !props.sending;
    /* a whole code pasted takes the place of what is there, a refused one say; added at its end,
     * past the eighth digit, it would be dropped */
    const paste = (e: ClipboardEvent) => {
        const pasted = codeDigits(e.clipboardData.getData('text'));
        if (pasted.length < CODE_LENGTH) return;
        e.preventDefault();
        code.become(pasted);
    };
    const tap = (e: MouseEvent<HTMLInputElement>) => {
        const boxes = [...(row.current?.querySelectorAll('.code-box') ?? [])];
        const box = boxes.findIndex(b => {
            const { left, right } = b.getBoundingClientRect();
            return e.clientX >= left && e.clientX <= right;
        });
        code.pick(e.currentTarget, box);
    };
    return (
        <form
            className="unpaired-form"
            onSubmit={e => {
                e.preventDefault();
                if (ready) props.onSpend(code.digits);
            }}
        >
            <label htmlFor={fieldId}>{CODE_HINT}</label>
            <div className="code-entry">
                <input
                    id={fieldId}
                    ref={props.field}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code.text}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => code.become(e.target.value)}
                    onCompositionStart={() => (code.composing.current = true)}
                    onCompositionEnd={e => {
                        code.composing.current = false;
                        code.become(e.currentTarget.value);
                    }}
                    onPaste={paste}
                    onClick={tap}
                    onSelect={e => code.settle(e.currentTarget)}
                />
                <Boxes digits={code.digits} marked={code.marked} row={row} />
            </div>
            {props.refused !== null && <p role="alert">{props.refused}</p>}
            <button type="submit" className="tool-btn unpaired-go" disabled={!ready}>
                Pair
            </button>
        </form>
    );
}
