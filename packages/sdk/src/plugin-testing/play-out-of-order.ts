import type { Catalogue } from '../catalogue/catalogue-schema.js';
import type { Condition } from '../condition.js';
import { guard, guardNotNull } from '../guard.js';
import { getStepStatus } from '../guide.js';
import { type Walkthrough } from '../guide-schema.js';
import { findNextStep } from '../next-step.js';
import { createEvaluationContext } from '../status.js';
import { walkthroughNow, type PlacedStep } from '../walkthrough-now.js';
import { make, newGame, withStory, type Play } from './play-state.js';

/*
 * For a plugin's own tests, never its `live.ts`: whether Next still leads on for a player who leaves
 * out what the story can do without, or does things out of order. Next takes a chapter for behind
 * once its last tracked step is done, so one that ends on a step nobody needs keeps Next for good,
 * and one whose last step can be done early hides what it still needs.
 */

/** The steps the story can't go on without, each with those that must be done before it. */
export type NeededSteps = Readonly<Record<string, readonly string[]>>;

/** The steps that have to be done before `id`, those before them too. */
function allBefore(id: string, needed: NeededSteps): Set<string> {
    const before = new Set<string>();
    const waiting = [...(needed[id] ?? [])];
    for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
        if (before.has(next)) continue;
        before.add(next);
        for (const earlier of needed[next] ?? []) waiting.push(earlier);
    }
    return before;
}

/** The needed steps with their chapters, in the walkthrough's order; throws on a list that can't be played. */
function placeNeeded(walkthrough: Walkthrough, needed: NeededSteps): PlacedStep[] {
    const ids = Object.keys(needed);
    guard(ids.length > 0, 'the list of needed steps names no step');
    const steps = walkthrough.chapters.flatMap(chapter =>
        chapter.steps.map(step => ({ chapter, step })),
    );
    for (const id of ids) {
        const placed = steps.find(({ step }) => step.id === id);
        guardNotNull(placed?.step.done, `${id} is no tracked step of the story played`);
        guard(placed?.chapter.optional !== true, `${id} is in an optional chapter`);
        for (const before of needed[id] ?? [])
            guard(before in needed, `${id} waits for ${before}, which isn't in the list`);
        guard(!allBefore(id, needed).has(id), `${id} waits for itself`);
    }
    return steps.filter(({ step }) => step.id in needed);
}

/**
 * Plays `input`'s walkthrough once for each needed step, with that one still to do, every needed step
 * that doesn't wait for it done, and all the others left out; then once with every needed step done.
 * Gives a line for each time Next isn't in the chapter of the step left out: none when the walkthrough
 * leads everyone on. Throws when a step left out reads done all the same: its play would pass on nothing.
 * `needed` is the pack's own knowledge, from the game's scripts.
 *
 * A game with several stories is played once for each, with its own list: `story` as `playAsNext`'s.
 */
export function playOutOfOrder(input: Catalogue, needed: NeededSteps, story?: Condition): string[] {
    const { cat, story: played } = withStory(input, story);
    const { walkthrough } = cat;
    guardNotNull(walkthrough, 'the catalogue has no walkthrough');
    const missions = new Map(cat.missions.map(m => [m.id, m.done]));
    const start = (): Play => {
        const play: Play = { walk: 'playOutOfOrder', state: newGame(cat), missions };
        if (played) make(played, true, play);
        return play;
    };
    const atStart = start().state;
    const there = walkthroughNow(walkthrough, atStart, createEvaluationContext(cat, atStart));
    const steps = placeNeeded(there, needed);

    const nextWithout = (left?: PlacedStep): string[] => {
        const play = start();
        const { state } = play;
        const statusOf = ({ step }: PlacedStep) =>
            getStepStatus(step, state, createEvaluationContext(cat, state));
        const doing = steps.filter(
            ({ step }) =>
                !left ||
                (step.id !== left.step.id && !allBefore(step.id, needed).has(left.step.id)),
        );
        /* one a later step already shows done is left as it is: a story's number would go back */
        for (const placed of doing)
            if (placed.step.done && statusOf(placed) !== 'done') make(placed.step.done, true, play);
        for (const placed of doing)
            guard(statusOf(placed) === 'done', () => `${placed.step.id} can't be made done`);

        const next = findNextStep(walkthrough, state, createEvaluationContext(cat, state));
        const at = next ? `${next.step.id} (${next.chapter.id})` : 'nothing';
        if (!left)
            return next?.tracked && next.chapter.optional !== true
                ? [`nothing needed is missing, and Next stays at ${at}, which can be left out`]
                : [];
        guard(
            statusOf(left) !== 'done',
            () =>
                `${left.step.id} reads done with only the others done: a step that shows it done waits for it`,
        );
        if (next?.chapter.id === left.chapter.id) return [];
        const order = there.chapters.map(c => c.id);
        const isHeld = !!next && order.indexOf(next.chapter.id) < order.indexOf(left.chapter.id);
        const what = `${left.step.id} is missing (${left.chapter.id})`;
        if (!isHeld) return [`${what}, and Next went past it to ${at}`];
        const why = next.step.id in needed ? 'waits for it' : 'can be left out';
        return [`${what}, and Next stays at ${at}, which ${why}`];
    };
    return [...steps, undefined].flatMap(nextWithout);
}
