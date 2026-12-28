import type { ConsentPrompt } from '../session/consent-messages.js';
import type { AppModel } from '../hooks/useAppModel.js';
import { BuildQuestionSlot } from '../panels/BuildQuestionSlot.js';
import { ReadQuestionSlot } from '../panels/ReadQuestionSlot.js';
import { ConsentBanners } from './ConsentBanners.js';

/** The first run's questions, in their order (FIRSTRUN-16, 17): the banner lines of a question
 * not drawn as a pop-up (SETTINGS-115), then the read question, then, never over it, the build
 * question. `readUp` is the read question the shell decided to draw, so the shell, the Connect
 * card and these agree in the same render. */
export function FirstRunQuestions(props: {
    m: AppModel;
    mayChange: boolean;
    streaming: boolean;
    hold: boolean;
    readUp: ConsentPrompt | null;
    onReadAway: (key: string) => void;
}) {
    const { m, readUp } = props;
    return (
        <>
            <ConsentBanners
                consent={m.live.consent}
                onOpenPlugin={m.shell.openPlugin}
                inPopUp={readUp?.promptId ?? null}
            />
            <ReadQuestionSlot prompt={readUp} onAway={props.onReadAway} />
            <BuildQuestionSlot
                m={m}
                mayChange={props.mayChange}
                streaming={props.streaming}
                hold={props.hold || readUp !== null}
            />
        </>
    );
}
