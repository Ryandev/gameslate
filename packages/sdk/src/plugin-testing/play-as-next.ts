import type { Catalogue } from '../catalogue/catalogue-schema.js';
import type { Condition } from '../condition.js';
import { evaluate } from '../condition.js';
import { guard } from '../guard.js';
import { findNextStep } from '../next-step.js';
import { entryName, namesMatcher } from '../spoilers.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types-schema.js';
import { chapterUnread, walkthroughNow } from '../walkthrough-now.js';
import { make, newGame, withStory, type Play } from './play-state.js';

/*
 * For a plugin's own tests, never its `live.ts`: the walk a pack's tests play over its catalogue.
 * It plays the whole walkthrough as the Next card shows it: each step comes up in the state just
 * before it, then its `done` is made true. The Next card, the AI's facts and its question all say
 * the next step's title, its own `revealWhen` met or not, so that title may name nothing else the
 * pack still holds back. It knows only names the catalogue gates; one gated on a pin or in a file
 * an extractor writes needs a test of the pack's own, over the same walk.
 */

interface Gated {
    id: string;
    name: string;
    reveal: Condition;
    /** the item it is, which a step may hand the player */
    item?: string | undefined;
}

/** Every name with a `revealWhen` of its own. */
function gatedNames(cat: Catalogue): Gated[] {
    const of = (id: string, name: string, reveal: Condition | undefined, item?: string): Gated[] =>
        reveal ? [{ id, name, reveal, item }] : [];
    const entries = [...cat.reference.flatMap(s => s.entries), ...(cat.itemGuide ?? [])];
    return [
        ...cat.items.flatMap(i => of(`item ${i.id}`, i.label, i.revealWhen, i.id)),
        ...cat.missions.flatMap(m => of(`mission ${m.id}`, m.title, m.revealWhen)),
        ...entries.flatMap(e => of(`reference ${e.id}`, entryName(e.title), e.revealWhen, e.item)),
        ...cat.collectibles
            .filter(s => s.namesSafe !== true)
            .flatMap(s =>
                (s.entries ?? []).flatMap(e => of(`row ${s.id}/${e.id}`, e.name, e.revealWhen)),
            ),
    ];
}

/** Throws when a step was never played because its story wasn't: the test would pass on nothing. */
function guardAllPlayed(cat: Catalogue, state: GameState, seen: readonly string[]): void {
    if (!cat.walkthrough) return;
    const ctx = createEvaluationContext(cat, state);
    const waiting = cat.walkthrough.chapters.find(c => chapterUnread(c, state, ctx));
    guard(
        !waiting,
        () => `chapter ${waiting?.id} has a step that waits for a story: give the story to play`,
    );
    guard(
        seen.length > 0 || walkthroughNow(cat.walkthrough, state, ctx).chapters.length > 0,
        'no step of the walkthrough is there: give the story to play',
    );
}

/**
 * Plays `input`'s walkthrough as Next: `seen` is the step ids in the order Next showed them, `told`
 * a line for each held-back thing a step's title names. Throws when a step's `done` can't be made
 * to hold, since it would stay next.
 *
 * A game with several stories is played once for each: `story` is what makes a story the one played
 * (`{ variant: 'second' }`, or a `{ ref }` to one of the catalogue's), held from the start. Throws,
 * rather than pass on steps never played (MISSIONS-72), when a step still waits for a story at the
 * end, when none is there at all, and on a variant the catalogue doesn't declare (with none
 * declared, one no `when` of the walkthrough names).
 */
export function playAsNext(
    input: Catalogue,
    story?: Condition,
): { seen: string[]; told: string[] } {
    const { cat, story: played } = withStory(input, story);
    const seen: string[] = [];
    const told: string[] = [];
    const state = newGame(cat);
    const play: Play = {
        walk: 'playAsNext',
        state,
        missions: new Map(cat.missions.map(m => [m.id, m.done])),
    };
    if (played) make(played, true, play);
    const gated = gatedNames(cat);
    const nextNow = () =>
        cat.walkthrough &&
        findNextStep(cat.walkthrough, state, createEvaluationContext(cat, state));
    for (let next = nextNow(); next; next = nextNow()) {
        const { chapter, step } = next;
        guard(!seen.includes(step.id), `step ${step.id} stays next: its done can't hold`);
        seen.push(step.id);
        state.locationId = step.locationId ?? chapter.locationId ?? 'nowhere';
        const ctx = createEvaluationContext(cat, state);
        const named = gated.filter(
            g => namesMatcher([g.name])(step.title) && evaluate(g.reveal, state, ctx) !== 'met',
        );
        if (step.done) make(step.done, true, play);
        for (const g of named)
            if (g.item === undefined || !state.inventory?.includes(g.item))
                told.push(`${step.id}: "${step.title}" names ${g.id}`);
        /* a last fight the game never saves: nothing comes up after it */
        if (!step.done) break;
    }
    guardAllPlayed(cat, state, seen);
    return { seen, told };
}
