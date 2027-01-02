import type { Catalogue } from '../catalogue/catalogue.js';
import { evaluate, type EvaluationContext } from '../condition.js';
import { belongsNow } from '../guide.js';
import {
    DEFAULT_SPOILER_LEVEL,
    namesMatcher,
    shownNames,
    unseenNames,
    type SpoilerLevel,
} from '../spoilers.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types.js';

/*
 * For a plugin's own tests, never its `live.ts` (TEMPLATE-38, #1426): a where-row of a tapped Ref entry
 * ("Kippo Village: Shop, 10 GP") is drawn by its own `revealWhen` alone, while the chat leaves the same
 * row out when its text names something the level still holds back (`namesUnseen`). A pack that opens
 * such a row by a story step names places the player may not have seen, on the screen.
 * The hiding is the pages' own (`unseenNames`, `shownNames`), so there is one copy of the level's rules.
 */

export interface RowSample {
    /** what the state is, for the lines */
    name: string;
    state: GameState;
    /** the names of the areas this state has not visited (the sdk cannot know them from the catalogue) */
    unvisitedAreas?: readonly string[];
}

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
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

interface DrawnRow {
    entryTitle: string;
    label: string;
    detail: string;
}

/* The rows the screen draws: `rowRevealed` (unmet and unknown both hold a row back), in the sections and entries that belong now. */
function drawnRows(cat: Catalogue, state: GameState, ctx: EvaluationContext): DrawnRow[] {
    const entries = cat.reference
        .filter(section => belongsNow(section.when, state, ctx))
        .flatMap(section => section.entries)
        .filter(entry => belongsNow(entry.when, state, ctx));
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
function lookAt(cat: Catalogue, sample: RowSample, level: SpoilerLevel) {
    const { name, state, unvisitedAreas = [] } = sample;
    const ctx = createEvaluationContext(cat, state);
    const input = { catalogue: cat, state, ctx, level, isRevealed: () => false, unvisitedAreas };
    const held = unseenNames(input);
    const namesUnseen = namesMatcher(held, shownNames(input));
    const drawn = drawnRows(cat, state, ctx);
    const problems = drawn.flatMap(row => {
        const text = `${row.label}: ${row.detail}`;
        if (!namesUnseen(text)) return [];
        const named = held.find(heldName => namesMatcher([heldName])(text)) ?? '';
        return [
            `${name}: ${row.entryTitle} row "${row.label}" names "${named}", which the chat holds back in this state`,
        ];
    });
    return { problems, rows: drawn.length };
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
    const looks = samples.map(sample => lookAt(cat, sample, level));
    const rows = looks.reduce((total, look) => total + look.rows, 0);
    const states = plural(samples.length, 'state', 'states');
    const said =
        rows === 0
            ? `looked at ${states} and found no drawn row in them`
            : `looked at ${plural(rows, 'drawn row', 'drawn rows')} in ${states}`;
    return { problems: looks.flatMap(look => look.problems), rows, said };
}
