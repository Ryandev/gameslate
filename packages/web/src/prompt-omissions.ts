/*
 * The prompt's "not shown" line (CHAT-08): what LIVE_STATE leaves out and why, as counts in the
 * core's own words, never the plugin's text.
 */

export const OMISSIONS = [
    'areas',
    'difficulties',
    'flags',
    'items',
    'objectives',
    'counters',
    'events',
    'facts',
    'enemies',
    'npcs',
    'spots',
] as const;
export type Omission = (typeof OMISSIONS)[number];
export type Counts = Partial<Record<Omission, number>>;

const OMISSION_WORDS: Record<Omission, [string, string]> = {
    areas: ['area name', 'area names'],
    difficulties: ['difficulty name', 'difficulty names'],
    flags: ['flag', 'flags'],
    items: ['item', 'items'],
    objectives: ['objective', 'objectives'],
    counters: ['counter', 'counters'],
    events: ['recent event', 'recent events'],
    facts: ['fact', 'facts'],
    enemies: ['enemy name', 'enemy names'],
    npcs: ['character', 'characters'],
    spots: ['map spot', 'map spots'],
};
const UNCATALOGUED = "not in the pack's catalogue";
const NO_PACK = 'no game pack loaded';
const OVER_LIMIT = "over the prompt's size limit";
const KEPT_BACK = "kept back by the player's spoiler setting: don't guess what they are";

/* "3 flags, 1 item and 2 facts" */
function countsPhrase(counts: Counts): string | undefined {
    const parts = OMISSIONS.flatMap(kind => {
        const n = counts[kind] ?? 0;
        const [one, many] = OMISSION_WORDS[kind];
        return n > 0 ? [`${n} ${n === 1 ? one : many}`] : [];
    });
    if (parts.length === 0) return undefined;
    const last = parts.pop();
    return parts.length > 0 ? `${parts.join(', ')} and ${last}` : last;
}

/**
 * What the block leaves out and why. `unnamed` is what the installed data doesn't name: with no
 * pack loaded yet, that is said rather than blamed on a catalogue that isn't there.
 */
export function omittedLine(
    unnamed: Counts,
    overLimit: Counts,
    packLoaded: boolean,
    /** what the spoiler level kept back, counted only at level 2 (SPOILERS-15) */
    keptBack: Counts = {},
): string | undefined {
    const lines = [
        [countsPhrase(unnamed), packLoaded ? UNCATALOGUED : NO_PACK],
        [countsPhrase(overLimit), OVER_LIMIT],
        [countsPhrase(keptBack), KEPT_BACK],
    ].flatMap(([phrase, why]) => (phrase ? [`${phrase} not shown: ${why}.`] : []));
    return lines.length > 0 ? lines.join(' ') : undefined;
}
