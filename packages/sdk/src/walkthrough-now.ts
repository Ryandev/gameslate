import {
    evaluate,
    type Condition,
    type ConditionResult,
    type EvaluationContext,
} from './condition.js';
import type { Walkthrough, WalkthroughChapter, WalkthroughStep } from './guide-schema.js';
import type { GameState } from './types-schema.js';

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

/** Whether a step of the chapter waits for a story that can't be read, so nothing says it is finished (MISSIONS-70). */
export const chapterUnread = (
    chapter: WalkthroughChapter,
    state: GameState,
    ctx: EvaluationContext,
): boolean => chapter.steps.some(step => stepThere({ chapter, step }, state, ctx) === 'unknown');

/** A step with the chapter it is in. */
export interface PlacedStep {
    chapter: WalkthroughChapter;
    step: WalkthroughStep;
}

/**
 * Whether a step of a story that can't be read may be next in place of `pick`, or of nothing left
 * to do (MISSIONS-70): one after the furthest step known done that comes before it. `after` is that
 * furthest one, null while none is. An `optional` chapter comes after every other, as Next has it
 * (MISSIONS-36), so a detour done says nothing about the story. Null: `pick` holds in any story.
 */
export function storyUnreadBefore(
    walkthrough: Walkthrough,
    pick: PlacedStep | null,
    state: GameState,
    ctx: EvaluationContext,
): { after: PlacedStep | null } | null {
    const steps = walkthrough.chapters.flatMap(chapter =>
        chapter.steps.map(step => ({ chapter, step })),
    );
    const main = steps.filter(({ chapter }) => chapter.optional !== true);
    const detours = steps.filter(({ chapter }) => chapter.optional === true);
    const at = (list: PlacedStep[]) => list.findIndex(({ step }) => step.id === pick?.step.id);
    const before = (list: PlacedStep[]) => (at(list) < 0 ? list : list.slice(0, at(list)));
    const held = (list: PlacedStep[]) => {
        const there = list.map(s => stepThere(s, state, ctx));
        const done = list.map(
            ({ step }, i) =>
                there[i] === 'met' && !!step.done && evaluate(step.done, state, ctx) === 'met',
        );
        const furthest = done.lastIndexOf(true);
        const unread = there.slice(furthest + 1).includes('unknown');
        return { unread, after: list[furthest] ?? null };
    };
    const story = held(before(main));
    if (story.unread) return { after: story.after };
    if (pick && at(main) >= 0) return null;
    const detour = held(before(detours));
    return detour.unread ? { after: detour.after ?? story.after } : null;
}
