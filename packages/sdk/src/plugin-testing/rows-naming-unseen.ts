import type { Catalogue } from '../catalogue/catalogue.js';
import { evaluate } from '../condition.js';
import { belongsNow } from '../guide.js';
import {
    DEFAULT_SPOILER_LEVEL,
    referenceFacts,
    saveReadIn,
    spoilerView,
    type SpoilerLevel,
} from '../spoilers.js';
import type { GameState } from '../types.js';
import {
    heldInSample,
    lookAtSamples,
    type HeldInSample,
    type NamedSample,
    type SampleLook,
} from './held-in-sample.js';

/*
 * For a plugin's own tests, never its `live.ts` (TEMPLATE-38, #1426): a where-row of a tapped Ref entry
 * ("Kippo Village: Shop, 10 GP") is drawn by its own `revealWhen` alone, while the chat leaves the same
 * row out when its text names something the level still holds back (`namesUnseen`). A pack that opens
 * such a row by a story step names places the player may not have seen, on the screen.
 * `heldInSample` says what is held back; `labelsNamingUnseen` is this check's sister.
 */

export type RowSample = NamedSample;

export interface RowsNamingUnseen {
    /** a line for each drawn row that names something still held back in its state */
    problems: string[];
    /** the drawn rows looked at */
    rows: number;
    /** what was looked at, in a sentence, for a test's output */
    said: string;
}

export interface RowsNamingUnseenOptions {
    /** the level the names are judged at: the default one a new player has */
    level?: SpoilerLevel;
    /** names a row may say from the start: those the game's manual or its opening gives */
    allowedNames?: readonly string[];
}

interface DrawnRow {
    entryTitle: string;
    label: string;
    detail: string;
}

/* The rows the screen draws: `rowRevealed` (unmet and unknown both hold a row back), of the entries
 * that belong now and that the level draws whole: one still a "?" opens on no rows. */
function drawnRows(
    cat: Catalogue,
    state: GameState,
    { ctx, heldNameIn }: HeldInSample,
    level: SpoilerLevel,
): DrawnRow[] {
    const entries = cat.reference
        .filter(section => belongsNow(section.when, state, ctx))
        .flatMap(section => section.entries)
        .filter(entry => belongsNow(entry.when, state, ctx))
        .filter(
            entry =>
                spoilerView(level, {
                    ...referenceFacts(entry, state, ctx),
                    namesUnseen: heldNameIn(entry.title) !== undefined,
                    saveRead: saveReadIn(state),
                }) === 'shown',
        );
    return entries.flatMap(entry =>
        (entry.rows ?? [])
            .filter(
                row =>
                    row.revealWhen === undefined || evaluate(row.revealWhen, state, ctx) === 'met',
            )
            .map(row => ({ entryTitle: entry.title, label: row.label, detail: row.detail })),
    );
}

/** The problem lines for one sample, and how many rows it drew. */
function lookAt(
    cat: Catalogue,
    sample: RowSample,
    level: SpoilerLevel,
    allowed: ReadonlySet<string>,
): SampleLook {
    const { name, state } = sample;
    const held = heldInSample(cat, sample, level, { allowed });
    const drawn = drawnRows(cat, state, held, level);
    const problems = drawn.flatMap(row => {
        const named = held.heldNameIn(`${row.label}: ${row.detail}`);
        if (named === undefined) return [];
        return [
            `${name}: ${row.entryTitle} row "${row.label}" names "${named}", which the chat holds back in this state`,
        ];
    });
    return { problems, drawn: drawn.length };
}

/**
 * Each sample's drawn where-rows held against what its own state hides. Empty `problems` is not a
 * pass on its own: read `said`, which names a run that found no drawn row.
 */
export function rowsNamingUnseen(
    cat: Catalogue,
    samples: readonly RowSample[],
    options: RowsNamingUnseenOptions = {},
): RowsNamingUnseen {
    const level = options.level ?? DEFAULT_SPOILER_LEVEL;
    const allowed = new Set(options.allowedNames);
    const {
        problems,
        drawn: rows,
        said,
    } = lookAtSamples(cat, samples, {
        one: 'drawn row',
        many: 'drawn rows',
        look: (resolved, sample) => lookAt(resolved, sample, level, allowed),
    });
    return { problems, rows, said };
}
