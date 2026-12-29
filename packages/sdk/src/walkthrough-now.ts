import {
    evaluate,
    type Condition,
    type ConditionResult,
    type EvaluationContext,
} from './condition.js';
import type { Walkthrough, WalkthroughChapter, WalkthroughStep } from './guide.js';
import type { GameState } from './types.js';

/*
 * Which chapters and steps of a walkthrough are there now (MISSIONS-67 to 70): a game with several
 * stories gives each its own through `when`. Everything that asks about a walkthrough asks it of
 * `walkthroughNow`'s, so no two pages can disagree about a step.
 */

const readWhen = (
    when: Condition | undefined,
    state: GameState,
    ctx: EvaluationContext,
): ConditionResult => (when ? evaluate(when, state, ctx) : 'met');

/**
 * The walkthrough as it is now: a chapter or a step whose `when` isn't met is left out, and a
 * chapter left with no step goes with them. A `when` that can't be read leaves its thing out too,
 * unlike Ref's (`belongsNow`): drawn, every story's steps would show at once. What nothing is left
 * out of is given back as the same object, so asking twice gives the same chapters.
 */
export function walkthroughNow(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): Walkthrough {
    const isThere = ({ when }: { when?: Condition | undefined }) =>
        readWhen(when, state, ctx) === 'met';
    const chapters = walkthrough.chapters.flatMap((chapter): WalkthroughChapter[] => {
        if (!isThere(chapter)) return [];
        const steps = chapter.steps.filter(isThere);
        if (steps.length === chapter.steps.length) return [chapter];
        return steps.length > 0 ? [{ ...chapter, steps }] : [];
    });
    const isWhole =
        chapters.length === walkthrough.chapters.length &&
        chapters.every((chapter, i) => chapter === walkthrough.chapters[i]);
    return isWhole ? walkthrough : { ...walkthrough, chapters };
}

/** Whether a step is there: its own `when` and its chapter's both hold. */
function stepThere(
    { chapter, step }: { chapter: WalkthroughChapter; step: WalkthroughStep },
    state: GameState,
    ctx: EvaluationContext,
): ConditionResult {
    const there = [chapter.when, step.when].map(when => readWhen(when, state, ctx));
    if (there.includes('unmet')) return 'unmet';
    return there.includes('unknown') ? 'unknown' : 'met';
}

/** Whether a chapter is there, `met` as soon as one of its steps is (MISSIONS-67, 71). */
export function chapterThere(
    chapter: WalkthroughChapter,
    state: GameState,
    ctx: EvaluationContext,
): ConditionResult {
    const steps = chapter.steps.map(step => stepThere({ chapter, step }, state, ctx));
    if (steps.includes('met')) return 'met';
    return steps.includes('unknown') ? 'unknown' : 'unmet';
}

/**
 * Whether something after the furthest step known done can't be read, so nothing may say the
 * walkthrough is finished (MISSIONS-63, 64, 70): a step's `done`, or a `when` that would say
 * whether the step is there at all. One before progress can't hold the page for ever.
 */
export function walkthroughUnread(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): boolean {
    const readings = walkthrough.chapters.flatMap(chapter =>
        chapter.steps.flatMap(step => readStep({ chapter, step }, state, ctx)),
    );
    return readings.slice(readings.lastIndexOf('done') + 1).includes('unread');
}

/** One step's reading; none for a step known not to be there. */
function readStep(
    { chapter, step }: { chapter: WalkthroughChapter; step: WalkthroughStep },
    state: GameState,
    ctx: EvaluationContext,
): Array<'done' | 'unread' | 'other'> {
    const there = stepThere({ chapter, step }, state, ctx);
    if (there === 'unmet') return [];
    if (there === 'unknown') return ['unread'];
    if (step.done === undefined) return ['other'];
    const done = evaluate(step.done, state, ctx);
    if (done === 'met') return ['done'];
    return [done === 'unknown' ? 'unread' : 'other'];
}
