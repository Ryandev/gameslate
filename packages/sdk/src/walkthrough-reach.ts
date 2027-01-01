import type { ConditionResult, EvaluationContext } from './condition.js';
import { getStepStatus } from './guide.js';
import { type Walkthrough } from './guide-schema.js';
import { readNext } from './next-step.js';
import type { GameState } from './types-schema.js';
import { walkthroughNow } from './walkthrough-now.js';

export interface WalkthroughReach {
    chapter: (id: string) => ConditionResult;
    step: (id: string) => ConditionResult;
}

/**
 * Which chapters and steps the player has reached: done, or at or before the next step
 * (`findNextStep`). With no next step, every one is reached once any is done, and unknown while
 * none is (a title screen reads nothing). One that isn't there now (`walkthroughNow`) is unknown.
 * While a story that can't be read may hold Next, only what is up to the furthest step known done is
 * reached (MISSIONS-70).
 */
export function walkthroughReach(
    all: Walkthrough,
    state: GameState,
    ctx: EvaluationContext,
): WalkthroughReach {
    const walkthrough = walkthroughNow(all, state, ctx);
    const flat = walkthrough.chapters.flatMap((chapter, ci) =>
        chapter.steps.map(step => ({ ci, step, status: getStepStatus(step, state, ctx) })),
    );
    const anyDone = flat.some(s => s.status === 'done');
    const reading = readNext(all, state, ctx);
    const next = reading.kind === 'next' ? reading.next : null;
    const upTo = reading.kind === 'unread' ? reading.after : next;
    const isPlaced =
        next !== null || (reading.kind === 'unread' && flat.some(s => s.status !== 'untracked'));
    const nextAt = flat.findIndex(s => s.step.id === upTo?.step.id);
    const nextChapter = walkthrough.chapters.findIndex(c => c.id === upTo?.chapter.id);
    const step = (id: string): ConditionResult => {
        const at = flat.findIndex(s => s.step.id === id);
        const s = flat[at];
        if (!s) return 'unknown';
        if (s.status === 'done' || at <= nextAt) return 'met';
        if (!isPlaced) return anyDone ? 'met' : 'unknown';
        return s.status === 'untracked' ? 'unknown' : 'unmet';
    };
    const chapter = (id: string): ConditionResult => {
        const ci = walkthrough.chapters.findIndex(c => c.id === id);
        if (ci < 0) return 'unknown';
        if (!isPlaced) return anyDone ? 'met' : 'unknown';
        if (ci <= nextChapter || flat.some(s => s.ci === ci && s.status === 'done')) return 'met';
        return 'unmet';
    };
    return { chapter, step };
}
