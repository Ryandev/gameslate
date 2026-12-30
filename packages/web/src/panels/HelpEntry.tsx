import { useId, type ReactNode } from 'react';
import { IconChevronDown } from '../icons.js';

/** Words that never break over a line. */
export const Whole = (props: { children: ReactNode }) => (
    <span className="unpaired-whole">{props.children}</span>
);

/** One question and, while it is open, its answer (PAIRING-134, SETTINGS-846): the unpaired page's
 * help and Settings' are drawn alike. */
export function HelpEntry(props: {
    question: string;
    open: boolean;
    onToggle: () => void;
    /** the heading level under the page's own title */
    level: 2 | 4;
    children: ReactNode;
}) {
    const answerId = useId();
    const Heading = props.level === 2 ? 'h2' : 'h4';
    return (
        <section>
            <Heading>
                <button
                    type="button"
                    className="unpaired-question"
                    aria-expanded={props.open}
                    aria-controls={props.open ? answerId : undefined}
                    onClick={props.onToggle}
                >
                    {props.question}
                    <IconChevronDown size={18} />
                </button>
            </Heading>
            {props.open && (
                <div id={answerId} className="unpaired-answer">
                    {props.children}
                </div>
            )}
        </section>
    );
}
