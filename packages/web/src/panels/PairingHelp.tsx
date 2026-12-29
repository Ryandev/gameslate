import { useId, useState, type ReactNode } from 'react';
import { PRODUCT_NAME } from '../brand.js';
import { IconChevronDown } from '../icons.js';

/*
 * The unpaired page's help (PAIRING-134): three questions, all closed at first and one answered
 * at a time. Pairing only: turning sharing off and Make primary are Settings'.
 */

/** Words that never break over a line. */
const Whole = (props: { children: ReactNode }) => (
    <span className="unpaired-whole">{props.children}</span>
);

const HOW = 'How do I pair?';
const WHY = 'Why am I seeing this?';
const STOP = 'How do I stop seeing it?';
type Question = typeof HOW | typeof WHY | typeof STOP;

function Entry(props: {
    question: Question;
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    const answerId = useId();
    return (
        <section>
            <h2>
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
            </h2>
            {props.open && (
                <div id={answerId} className="unpaired-answer">
                    {props.children}
                </div>
            )}
        </section>
    );
}

export function PairingHelp(props: {
    /** the port the page was opened on: the PC serves http and https on the one port */
    port: string;
    /** the page has the boxes: over plain http it has none (PAIRING-72) */
    canType: boolean;
}) {
    const [shown, setShown] = useState<Question | null>(null);
    const entry = (question: Question) => ({
        question,
        open: shown === question,
        onToggle: () => setShown(shown === question ? null : question),
    });
    return (
        <div className="unpaired-help">
            <Entry {...entry(HOW)}>
                <ul>
                    <li>On your PC, open {PRODUCT_NAME}</li>
                    <li>
                        Go to <Whole>Settings→Share</Whole>
                    </li>
                    <li>
                        Press <Whole>Add a device</Whole>
                    </li>
                    <li>
                        {props.canType
                            ? 'Type the code here and press Pair'
                            : 'Open the address it shows, follow the steps, and type the code there'}
                    </li>
                </ul>
            </Entry>
            <Entry {...entry(WHY)}>
                <p>
                    Only devices you’ve paired can open {PRODUCT_NAME}. This one is new to your PC,
                    or was removed from it. A Home Screen icon you deleted and added again counts as
                    new.
                </p>
            </Entry>
            <Entry {...entry(STOP)}>
                <p>Pair once, and it won’t come back.</p>
                {/* only that address is the PC; any other is a device on the network (PAIRING-73) */}
                <p>
                    Using the PC itself? Open <Whole>{`http://localhost:${props.port}`}</Whole>{' '}
                    there instead.
                </p>
            </Entry>
        </div>
    );
}
