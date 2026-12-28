import { AskOnly } from '../chat/canAsk.js';
import { AskAction } from '../widgets/GuideBits.js';
import type { GuideContext } from '../prompt/guide-context.js';

/** "Ask about this" for a card that is about one thing (REFMAN-41): the same question Ref's own
 * entry asks. Row and button are drawn only while the chat can be asked, so a card with no AI
 * leaves no empty row (CHAT-13, REFMAN-51). */
export function AskThis({ guide, title }: { guide: GuideContext; title: string }) {
    return (
        <AskOnly>
            <div className="guide-acts">
                <AskAction
                    guide={guide}
                    prompt={`Tell me about ${title}: what it is for, and how I get it from where I am now. Keep it short.`}
                />
            </div>
        </AskOnly>
    );
}
