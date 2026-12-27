import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuietAfter } from '../hooks/useQuietAfter.js';
import type { ConsentAnswer, ConsentPrompt } from '../session/consent-messages.js';
import { WORDS } from '../session/consent-words.js';
import { ConsentDialog } from './ConsentDialog.js';
import { readQuestionKey } from './readQuestionRules.js';
import { holdTab, inertAllBut } from './SpoilerFirstOpen.js';

/*
 * The first-time read question as a pop-up (docs/specs/first-run.md, FIRSTRUN-16), in place of the
 * banner's link into Settings: the same dialog Settings shows (SETTINGS-107, 110), its words the
 * core's own, drawn over the whole app that waits inert behind it, as the build question is.
 */
export function ReadQuestion(props: {
    prompt: ConsentPrompt;
    onAnswer: (promptId: string, answer: ConsentAnswer) => Promise<void>;
    /** put away for now, from the Close an answer that keeps failing offers */
    onClose?: () => void;
}) {
    const backdrop = useRef<HTMLDivElement>(null);
    const dialog = useRef<HTMLElement>(null);
    const quiet = useQuietAfter(readQuestionKey(props.prompt));
    useLayoutEffect(() => {
        const node = backdrop.current;
        if (!node) return undefined;
        const undo = inertAllBut(node);
        dialog.current?.focus();
        return undo;
    }, []);
    return createPortal(
        <div ref={backdrop} className="settings-backdrop">
            <section
                ref={dialog}
                className="settings-modal connect-modal read-question"
                role="dialog"
                aria-modal="true"
                aria-label={WORDS.title(props.prompt.game.name)}
                tabIndex={-1}
                onKeyDown={holdTab}
            >
                <ConsentDialog
                    key={props.prompt.promptId}
                    prompt={props.prompt}
                    onAnswer={props.onAnswer}
                    quiet={quiet}
                    popup
                    {...(props.onClose ? { onClose: props.onClose } : {})}
                />
            </section>
        </div>,
        document.body,
    );
}
