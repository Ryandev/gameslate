import type { CustomMapPin } from '@gameslate/sdk';
import type { ChatTurn } from '../ai/llm.js';

/*
 * A note, or a question GameSlate wrote around one, that holds something like a key is never sent
 * (CHAT-30). What counts as one is asked of `holdsKey` (ai-settings.ts), which knows this device's.
 */

export type HoldsKey = (text: string) => boolean;

/** Said in the editor as the note is saved. */
export const KEY_NOTE_SAVED =
    'Saved. This note looks like it holds a key, so your AI is never sent it.';
/** Said in place of an answer, when the question itself is about such a note. */
export const KEY_QUESTION = 'Not sent: this note looks like it holds a key.';

export const noteHoldsKey = (pin: Pick<CustomMapPin, 'label' | 'note'>, holdsKey: HoldsKey) =>
    [pin.label, pin.note ?? ''].some(holdsKey);

/** The notes that may be sent, and how many may not. */
export function notesToSend(notes: readonly CustomMapPin[], holdsKey: HoldsKey) {
    const sent = notes.filter(n => !noteHoldsKey(n, holdsKey));
    return { sent, heldBack: notes.length - sent.length };
}

/** "1 note was not sent: it looks like it holds a key", or null for none. */
export function heldBackNote(count: number): string | null {
    if (count === 0) return null;
    return count === 1
        ? '1 note was not sent: it looks like it holds a key'
        : `${count} notes were not sent: they look like they hold a key`;
}

/** The earlier turns without a question written around such a note, the reply it got, and any reply
 * that quotes a key. What the player typed stays as written. */
export function turnsToSend(turns: readonly ChatTurn[], holdsKey: HoldsKey): ChatTurn[] {
    const isHeld = (t: ChatTurn | undefined) =>
        t?.role === 'user' && t.asked !== 'typed' && holdsKey(t.content);
    return turns.filter((t, i) =>
        t.role === 'assistant' ? !isHeld(turns[i - 1]) && !holdsKey(t.content) : !isHeld(t),
    );
}
