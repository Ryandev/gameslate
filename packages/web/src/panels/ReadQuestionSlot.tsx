import { postConsentAnswer } from '../session/consent-answer.js';
import type { ConsentAnswer, ConsentPrompt } from '../session/consent-messages.js';
import { ReadQuestion } from './ReadQuestion.js';
import { readQuestionKey } from './readQuestionRules.js';

/** The read question where the shell shows it (FIRSTRUN-16 to 18): `prompt` is the one
 * `readPopUpFor` chose, so the shell and this agree in the same render about whether it is up (the
 * tray's Connect card and the .local toast read that, not a signal sent after the paint). */
export function ReadQuestionSlot(props: {
    prompt: ConsentPrompt | null;
    onAway: (key: string) => void;
    onAnswer?: (promptId: string, answer: ConsentAnswer) => Promise<void>;
}) {
    const { prompt } = props;
    if (prompt === null) return null;
    return (
        <ReadQuestion
            prompt={prompt}
            onAnswer={props.onAnswer ?? postConsentAnswer}
            onClose={() => props.onAway(readQuestionKey(prompt))}
        />
    );
}
