import { AskOnly } from '../chat/canAsk.js';

/** "Ask Guide" on a mission, a timeline entry, an item or a field note: drawn only while the chat can be asked (CHAT-13). */
export function AskGuideButton({ onAsk }: { onAsk: () => void }) {
    return (
        <AskOnly>
            <button type="button" className="bomber-ask-btn" onClick={onAsk}>
                Ask Guide
            </button>
        </AskOnly>
    );
}
