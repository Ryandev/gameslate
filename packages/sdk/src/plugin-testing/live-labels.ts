import type { Catalogue } from '../catalogue/catalogue.js';
import {
    DEFAULT_SPOILER_LEVEL,
    entryName,
    namesMatcher,
    unseenNames,
    type SpoilerLevel,
} from '../spoilers.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types.js';

/*
 * For a plugin's own tests, never its `live.ts` (TEMPLATE-33, #1411): a live enemy's or person's label
 * is drawn on the Map as the plugin sends it, and Ref holds a name back with `seenWhen` or a reveal.
 * A label that names something Ref, Missions or the walkthrough still hides in that same state gives
 * it away: on 2027-01-01 a strong enemy stood waiting as the room loaded, and the Map named him from the
 * first step in while Ref still hid the name (three times, in two games, in unreleased work).
 * The hiding is the pages' own (`unseenNames`), so there is one copy of the level's rules, and an
 * ordinary enemy that counts as met once drawn is not flagged: its entry is open in that state.
 */

export interface LiveSample {
    /** what the state is, for the lines */
    name: string;
    state: GameState;
}

export interface LiveLabels {
    /** a line for each live mark whose label names something still held back in its state */
    problems: string[];
    /** the live marks looked at (enemies and people) */
    marks: number;
    /** the states with a boss in them */
    bossStates: number;
    /** what was looked at, in a sentence, for a test's output (it says so when nothing was) */
    said: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Each sample's live labels held against what its own state hides, at `level` (the default one a
 * new player has). Empty `problems` is not a pass on its own: read `said`, which names a run that
 * found no live mark, and one with no state that has a boss waiting.
 */
export function liveLabelsHeld(
    cat: Catalogue,
    samples: readonly LiveSample[],
    level: SpoilerLevel = DEFAULT_SPOILER_LEVEL,
): LiveLabels {
    const problems: string[] = [];
    let marks = 0;
    let bossStates = 0;
    for (const { name, state } of samples) {
        const enemies = state.enemies ?? [];
        const people = state.npcs ?? [];
        if (enemies.some(e => e.boss === true)) bossStates += 1;
        const labelled = [
            ...enemies.map(e => ({ kind: 'enemy', label: e.label })),
            ...people.map(p => ({ kind: 'person', label: p.label })),
        ];
        marks += labelled.length;
        if (labelled.length === 0) continue;
        const hidden = unseenNames({
            catalogue: cat,
            state,
            ctx: createEvaluationContext(cat, state),
            level,
            isRevealed: () => false,
            unvisitedAreas: [],
        });
        for (const { kind, label } of labelled) {
            /* "Orrin, the warden" holds the name "Orrin" (SPOILERS-35) */
            const named = hidden.find(h => namesMatcher([h, entryName(h)])(label));
            if (named !== undefined)
                problems.push(
                    `${name}: ${kind} "${label}" names "${named}", which Ref, Missions or the walkthrough still hold back in this state`,
                );
        }
    }
    const said =
        marks === 0
            ? `looked at ${plural(samples.length, 'state', 'states')} and found no live enemy or person in them`
            : `looked at ${plural(marks, 'live mark', 'live marks')} in ${plural(samples.length, 'state', 'states')}` +
              (bossStates === 0
                  ? '; none of them has a boss waiting'
                  : `; ${plural(bossStates, 'has', 'have')} a boss`);
    return { problems, marks, bossStates, said };
}
