import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

/*
 * SPOILERS-81: whether a walkthrough step's directions ("how to do it") are drawn. The one answer
 * for every place that draws them: the Next card, a step's row, card or stop, and the step's Ask,
 * whose prompt carries the directions to the chat.
 */

/** Where a step's Show how is remembered, among the game's reveals (SPOILERS-78). */
export const stepHowKey = (stepId: string) => `how:${stepId}`;

/**
 * "Everything" always; a step that isn't Next, with the tap that opens its row; the Next step once
 * its Hint was tapped ("Only what I've found", this visit only) or its Show how was ("Where to go
 * next", remembered).
 */
export function stepHowOpen(
    scope: Pick<SpoilerScope, 'level' | 'isRevealed'>,
    step: { id: string; next: boolean },
    hintTapped: boolean,
): boolean {
    if (scope.level === 'all' || !step.next || hintTapped) return true;
    return scope.level === 'left' && scope.isRevealed(stepHowKey(step.id));
}
