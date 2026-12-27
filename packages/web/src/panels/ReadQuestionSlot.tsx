import { postConsentAnswer } from '../session/consent-answer.js';
import type { ConsentAnswer, ConsentState } from '../session/consent-messages.js';
import { useTellAsked } from './BuildQuestionSlot.js';
import { ReadQuestion } from './ReadQuestion.js';
import { readPopUpFor } from './readQuestionRules.js';

/** The read question where the shell shows it (FIRSTRUN-16 to 18): a pop-up for a screen that may
 * answer, first of the two, and told to what must not be beside it. */
export function ReadQuestionSlot(props: {
    consent: ConsentState | null;
    mayChange: boolean;
    hold: boolean;
    onAnswer?: (promptId: string, answer: ConsentAnswer) => Promise<void>;
}) {
    const prompt = readPopUpFor(props);
    useTellAsked('read', prompt !== null);
    return prompt === null ? null : (
        <ReadQuestion prompt={prompt} onAnswer={props.onAnswer ?? postConsentAnswer} />
    );
}
