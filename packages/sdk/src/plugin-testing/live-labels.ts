import type { Catalogue } from '../catalogue/catalogue-schema.js';
import { DEFAULT_SPOILER_LEVEL, entryName, namesMatcher, unseenNames } from '../spoilers.js';
import { type SpoilerLevel } from '../spoilers-schema.js';
import { evaluate } from '../condition.js';
import type { ActorNotesFile } from '../map/actor-notes.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types-schema.js';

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

export interface LiveLabelOptions {
    /** the level the names are judged at: the default one a new player has */
    level?: SpoilerLevel;
    /**
     * The pack's actor notes (`actors` of its local file): an enemy's entry in Ref is held back by
     * its `seenWhen`, which the catalogue does not hold (QUEST-09, QUEST-10). Left out, those names
     * are not looked at, and `said` says so.
     */
    actors?: ActorNotesFile['actors'];
}

/* What Ref, the walkthrough and the actor notes hold back in this state: not items or missions (a
 * label that shares a word with an item is no give-away). */
function heldBack(
    cat: Catalogue,
    state: GameState,
    level: SpoilerLevel,
    actors: ActorNotesFile['actors'] | undefined,
): string[] {
    const ctx = createEvaluationContext(cat, state);
    const names = unseenNames({
        catalogue: { ...cat, items: [], missions: [], missionSections: undefined },
        state,
        ctx,
        level,
        isRevealed: () => false,
        unvisitedAreas: [],
    });
    /* SPOILERS-01: a step gated by its own reveal is drawn once it holds, at the levels that mask */
    const steps =
        level === 'all'
            ? []
            : (cat.walkthrough?.chapters ?? []).flatMap(c =>
                  c.steps
                      .filter(
                          s =>
                              s.revealWhen !== undefined &&
                              evaluate(s.revealWhen, state, ctx) !== 'met',
                      )
                      .map(s => s.title),
              );
    /* QUEST-10, QUEST-14: an enemy is named once the game says it was met; with no record, not at all,
     * unless the pack says its names are no spoiler */
    const namesSafe = cat.actorNotes?.reference?.namesSafe === true;
    const enemies =
        level === 'all' || namesSafe
            ? []
            : Object.values(actors ?? {}).flatMap(a =>
                  a.name !== undefined &&
                  (a.seenWhen === undefined || evaluate(a.seenWhen, state, ctx) !== 'met')
                      ? [a.name]
                      : [],
              );
    return [...names, ...steps, ...enemies];
}

/**
 * Each sample's live labels held against what its own state hides. Empty `problems` is not a pass
 * on its own: read `said`, which names a run that found no live mark, one with no state that has a
 * boss waiting, and one given no actor notes.
 */
export function liveLabelsHeld(
    cat: Catalogue,
    samples: readonly LiveSample[],
    options: LiveLabelOptions = {},
): LiveLabels {
    const level = options.level ?? DEFAULT_SPOILER_LEVEL;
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
        const hidden = heldBack(cat, state, level, options.actors);
        for (const { kind, label } of labelled) {
            /* "Orrin, the warden" holds the name "Orrin" (SPOILERS-35) */
            const named = hidden.find(h => namesMatcher([h, entryName(h)])(label));
            if (named !== undefined)
                problems.push(
                    `${name}: ${kind} "${label}" names "${named}", which Ref or the walkthrough still hold back in this state`,
                );
        }
    }
    const said =
        marks === 0
            ? `looked at ${plural(samples.length, 'state', 'states')} and found no live enemy or person in them`
            : `looked at ${plural(marks, 'live mark', 'live marks')} in ${plural(samples.length, 'state', 'states')}` +
              (bossStates === 0
                  ? '; none of them has a boss waiting'
                  : `; ${plural(bossStates, 'has', 'have')} a boss`) +
              (options.actors === undefined
                  ? '; no actor notes were given, so enemy entries were not looked at'
                  : '');
    return { problems, marks, bossStates, said };
}
