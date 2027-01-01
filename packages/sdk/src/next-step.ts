import { evaluate, type EvaluationContext } from './condition.js';
import { getStepStatus } from './guide.js';
import { type Walkthrough, type WalkthroughChapter, type WalkthroughStep } from './guide-schema.js';
import type { GameState } from './types-schema.js';
import { storyUnreadBefore, walkthroughNow, type PlacedStep } from './walkthrough-now.js';

/* Which step of a walkthrough is next, for every page, the Map and the chat alike. */

export interface NextStep {
    chapter: WalkthroughChapter;
    step: WalkthroughStep;
    /** false: the save can't show when this step is done (a final boss the game never saves) */
    tracked: boolean;
    /**
     * MISSIONS-37: steps the game doesn't record that sit between the furthest step done and this
     * one, in the walkthrough's order. The order of next steps doesn't change; this says what it
     * went past.
     */
    passedOver: WalkthroughStep[];
}

/* A chapter is behind the player once its last tracked step (its boss, its milestone) is done. */
function chapterBehind(chapter: WalkthroughChapter, state: GameState, ctx: EvaluationContext) {
    const tracked = chapter.steps
        .map(s => getStepStatus(s, state, ctx))
        .filter(s => s !== 'untracked');
    return tracked.length > 0 && tracked[tracked.length - 1] === 'done';
}

/**
 * The first step the save says isn't done, in the first chapter the player hasn't put behind
 * them. A chapter is behind once its last tracked step is done: the story has moved past
 * anything earlier in it even when the save no longer shows it (a burnt shield, an item swapped
 * for its upgrade), and one early item from a later chapter doesn't make the chapter behind.
 * Chapters done out of order (one temple before another) leave the earlier one still to do.
 * An `optional` chapter is passed over while any other chapter has a step to do, tracked or
 * untracked (MISSIONS-36).
 * Untracked steps are passed over while a tracked one is open: nothing says the player still has
 * them to do. With none open, the first step with no done condition after the furthest one done
 * (the game's last fights, which it never saves), marked untracked. null: nothing left after that either.
 * Only what is there now is asked (`walkthroughNow`, MISSIONS-68), and null too while a step whose
 * story can't be read may come first (`readNext`, MISSIONS-70).
 */
export function findNextStep(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): NextStep | null {
    const reading = readNext(walkthrough, state, ctx);
    return reading.kind === 'next' ? reading.next : null;
}

/** What is next: a step; `unread` when a step whose story can't be read may be (MISSIONS-70), with
 * the furthest step known done before it (`after`); or `none`, nothing left. */
export type NextReading =
    | { kind: 'next'; next: NextStep }
    | { kind: 'unread'; after: PlacedStep | null }
    | { kind: 'none' };

/** `findNextStep`, told apart where it gives null. */
export function readNext(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): NextReading {
    const now = walkthroughNow(walkthrough, state, ctx);
    const found = pickNextStep(now, state, ctx);
    const held = storyUnreadBefore(walkthrough, found, state, ctx);
    if (held) return { kind: 'unread', after: held.after };
    if (!found) return { kind: 'none' };
    return {
        kind: 'next',
        next: { ...found, passedOver: passedOverBefore(now, state, ctx, found) },
    };
}

/**
 * Whether, with no next step, something can't be read, so nothing may say the walkthrough is
 * finished: a story (MISSIONS-70), or the `done` of a step after the furthest one known done
 * (MISSIONS-63, 64; one before progress can't hold the page for ever).
 */
export function walkthroughUnread(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): boolean {
    if (readNext(walkthrough, state, ctx).kind === 'unread') return true;
    const steps = walkthroughNow(walkthrough, state, ctx).chapters.flatMap(c => c.steps);
    const furthest = steps.map(s => getStepStatus(s, state, ctx)).lastIndexOf('done');
    return steps
        .slice(furthest + 1)
        .some(s => s.done !== undefined && evaluate(s.done, state, ctx) === 'unknown');
}

type NextPick = Omit<NextStep, 'passedOver'>;

function pickNextStep(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): NextPick | null {
    const tracked = (optional: boolean): NextPick | null => {
        for (const chapter of walkthrough.chapters) {
            if ((chapter.optional === true) !== optional) continue;
            if (chapterBehind(chapter, state, ctx)) continue;
            const step = chapter.steps.find(s => getStepStatus(s, state, ctx) === 'not_done');
            if (step) return { chapter, step, tracked: true };
        }
        return null;
    };
    /* MISSIONS-36: a tracked step, then an untracked one, in a chapter that is not optional; then
     * the same in the optional ones */
    return (
        tracked(false) ??
        firstUntrackedAfterFurthestDone(walkthrough, state, ctx, false) ??
        tracked(true) ??
        firstUntrackedAfterFurthestDone(walkthrough, state, ctx, true)
    );
}

function firstUntrackedAfterFurthestDone(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
    optional: boolean,
): NextPick | null {
    const all = walkthrough.chapters.flatMap(chapter =>
        chapter.steps.map(step => ({ chapter, step })),
    );
    const status = all.map(({ step }) => getStepStatus(step, state, ctx));
    const furthest = status.lastIndexOf('done');
    if (furthest < 0) return null;
    /* only a step with nothing to read: one whose flag is just unread now may be done already */
    const found = all.find(
        ({ chapter, step }, i) =>
            i > furthest && step.done === undefined && (chapter.optional === true) === optional,
    );
    return found ? { ...found, tracked: false } : null;
}

/* MISSIONS-37: unrecorded steps after the furthest done and before `next`; an optional chapter's
 * only when it holds `next`; none while nothing is done */
function passedOverBefore(
    walkthrough: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
    next: NextPick,
): WalkthroughStep[] {
    const all = walkthrough.chapters.flatMap(chapter =>
        chapter.steps.map(step => ({ chapter, step })),
    );
    const furthest = all.reduce(
        (at, { step }, i) => (getStepStatus(step, state, ctx) === 'done' ? i : at),
        -1,
    );
    if (furthest < 0) return [];
    const nextAt = all.findIndex(({ step }) => step === next.step);
    return all
        .filter(
            ({ chapter, step }, i) =>
                i > furthest &&
                i < nextAt &&
                step.done === undefined &&
                (chapter.optional !== true || chapter === next.chapter),
        )
        .map(({ step }) => step);
}
