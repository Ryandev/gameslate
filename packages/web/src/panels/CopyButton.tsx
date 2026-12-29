import { useEffect, useRef, useState } from 'react';
import { IconCopy } from '../icons.js';

/** A button that copies `text` to the clipboard on a tap, and says "Copied" for a moment. The
 * clipboard is written on the tap alone, and nothing is sent. A browser with no clipboard (a phone
 * at http://<ip>) or one that refuses leaves the button as it was: the text stays on the page to
 * select. `className` gives the caller's own 44 px rule. */
export function CopyButton(props: { text: string; className: string }) {
    const [copied, setCopied] = useState(false);
    const timer = useRef<number | undefined>(undefined);
    /* the "Copied" timer ends with the page */
    useEffect(() => () => window.clearTimeout(timer.current), []);
    return (
        <button
            type="button"
            className={`tool-btn ${props.className}`}
            onClick={() => {
                const write = navigator.clipboard?.writeText(props.text);
                /* Recovered: a refused write leaves the button as it was; the text is on the page to select */
                write?.then(
                    () => {
                        setCopied(true);
                        timer.current = window.setTimeout(() => setCopied(false), 1800);
                    },
                    () => undefined,
                );
            }}
        >
            <IconCopy />
            <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
    );
}
