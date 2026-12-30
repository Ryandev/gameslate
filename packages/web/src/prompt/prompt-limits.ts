import { promptJson } from './prompt-data.js';

/*
 * How much of each section a question sends (CHAT-24), in characters as sent. A text goes whole or
 * not at all: one cut short could say the opposite of what it said.
 */

export const PROMPT_LIMITS = {
    guide: 2_000,
    room: 3_000,
    reference: 4_000,
    landmarks: 6_000,
    focusedPin: 2_000,
    notesElsewhere: 1_000,
    curatedNotes: 2_000,
    /** the earlier messages together */
    history: 12_000,
    /** the instructions as a whole */
    instructions: 30_000,
} as const;

/** one text of a section */
export const PROMPT_TEXT_MAX = 600;
/** the game's title, a place's or a floor's name, and an id */
export const PROMPT_NAME_MAX = 200;

/** A place's or floor's name as a question may carry it; nothing for one over the limit. */
export const boundedName = (name: string): string | undefined =>
    name.length <= PROMPT_NAME_MAX ? name : undefined;

/** A pin's or a hint's id, or a link's, as a question may carry it: never cut, for a cut one names nothing. */
export const isSendableId = (id: string): boolean => id.length <= PROMPT_NAME_MAX;

export const isLongText = (text: string): boolean => text.length > PROMPT_TEXT_MAX;

/** The value without its texts over `PROMPT_TEXT_MAX`; undefined when it is one itself. */
export function withoutLongTexts(value: unknown): unknown {
    if (typeof value === 'string') return isLongText(value) ? undefined : value;
    if (Array.isArray(value)) {
        return value.map(withoutLongTexts).filter(v => v !== undefined);
    }
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
        Object.entries(value).flatMap(([k, v]) => {
            const kept = withoutLongTexts(v);
            return kept === undefined ? [] : [[k, kept]];
        }),
    );
}

/** The entries that fit `limit` as a JSON list, in order; one too big makes room for the next. */
export function fitList<T>(entries: readonly T[], limit: number): { kept: T[]; left: number } {
    const kept: T[] = [];
    let used = '[]'.length;
    for (const entry of entries) {
        const cost = promptJson(entry).length + ','.length;
        if (used + cost > limit) continue;
        used += cost;
        kept.push(entry);
    }
    return { kept, left: entries.length - kept.length };
}
