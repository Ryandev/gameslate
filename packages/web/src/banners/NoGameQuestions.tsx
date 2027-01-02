import { useId, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { GAMES_LIST_URL } from '../settings/appConfig.js';
import { IconChat, IconChevronDown, IconGamepad, IconWrench } from '../icons.js';
import type { PcRead } from '../hooks/usePcOs.js';
import { useOpensSetup } from './SetupAsk.js';
import { BrowserLink, SetupAnswer, StuckAnswer } from './SetupHelp.js';

type QuestionId = 'supported' | 'setup' | 'stuck';

/** One question that opens in place under itself (SHELL-57): a button with its state said to a
 * screen reader, the answer drawn only while it is open. */
function Question(props: {
    title: string;
    icon: ReactNode;
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    const bodyId = useId();
    return (
        <section className={`no-game-q${props.open ? ' is-open' : ''}`}>
            <h3 className="no-game-q-head">
                <button
                    type="button"
                    className="no-game-q-button"
                    aria-expanded={props.open}
                    aria-controls={props.open ? bodyId : undefined}
                    onClick={props.onToggle}
                >
                    <span className="no-game-q-icon">{props.icon}</span>
                    <span className="no-game-q-title">{props.title}</span>
                    <span className="no-game-q-chevron">
                        <IconChevronDown />
                    </span>
                </button>
            </h3>
            {props.open && (
                <div id={bodyId} className="no-game-q-body">
                    {props.children}
                </div>
            )}
        </section>
    );
}

function SupportedAnswer() {
    return (
        <>
            <p>
                New games are always being added. For the full list, please check the online games
                list:
            </p>
            <p>
                <BrowserLink href={GAMES_LIST_URL}>
                    {GAMES_LIST_URL.replace(/^https:\/\//, '')}
                </BrowserLink>
            </p>
        </>
    );
}

/* "Show me how" in the line over this page (SHELL-85): the steps open, in view and with the focus */
function useOpenedByLine(openSetup: () => void) {
    const box = useRef<HTMLDivElement>(null);
    useOpensSetup(() => {
        flushSync(openSetup);
        const asked = box.current?.querySelector<HTMLElement>('[aria-expanded="true"]');
        asked?.focus({ preventScroll: true });
        asked?.closest('section')?.scrollIntoView?.({ block: 'nearest' });
    });
    return box;
}

/** The three questions of the no-game page (SHELL-57): all closed at first, one open at a time. */
export function NoGameQuestions(props: { pc: PcRead | undefined }) {
    const [open, setOpen] = useState<QuestionId | null>(null);
    /* counts the line's presses: each draws the steps anew, without the side chosen before */
    const [asked, setAsked] = useState(0);
    const box = useOpenedByLine(() => {
        setOpen('setup');
        setAsked(asked + 1);
    });
    const ask = (id: QuestionId) => ({
        open: open === id,
        onToggle: () => setOpen(open === id ? null : id),
    });
    return (
        <div className="no-game-questions" ref={box}>
            <Question title="Is my game supported?" icon={<IconGamepad />} {...ask('supported')}>
                <SupportedAnswer />
            </Question>
            <Question
                title="How do I set up Mabel with my game?"
                icon={<IconWrench />}
                {...ask('setup')}
            >
                <SetupAnswer key={asked} pc={props.pc} />
            </Question>
            <Question title="Still stuck?" icon={<IconChat size={16} />} {...ask('stuck')}>
                <StuckAnswer />
            </Question>
        </div>
    );
}
