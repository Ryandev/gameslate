import {
    createEvaluationContext,
    evaluate,
    getStepStatus,
    readNext,
    spoilerKey,
    variantShuffling,
    walkthroughNow,
    walkthroughReach,
    walkthroughUnread,
    type EvaluationContext,
    type GameManifest,
    type GameState,
    type NextStep,
    type PackData,
    type WalkthroughChapter,
    type WalkthroughStep,
} from '@gameslate/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { nextPlace } from '../widgets/next-place.js';
import { stepHowOpen } from '../widgets/step-how.js';
import { chapterView, stepView } from '../widgets/WalkthroughPassedOver.js';
import { itemNames } from './prompt-state.js';
import { boundedName, isLongText, PROMPT_LIMITS } from './prompt-limits.js';
import { promptJson } from './prompt-data.js';

/*
 * The prompt's GUIDE section (CHAT-14 to CHAT-16): the walkthrough's Next step and the ones beside
 * it, no more of each than Missions draws at the player's level.
 */

/** GameSlate's own words where the directions wait for Show how (CHAT-15). */
export const UNOPENED =
    'The guide has directions for this step and the player has not opened them (Show how): do not present your own as the guide’s.';
const FINISHED = 'Every step the game tracks is done.';
const NOT_RECORDED = 'The game does not record when this step is done.';
const LONG_TITLE = 'a step whose title is too long to send';

type HeldWord = 'have' | 'missing' | 'not read';
interface GuideStep {
    title: string;
    directions?: string;
}
interface GuideNext extends GuideStep {
    place?: string;
    needs?: { item: string; held: HeldWord }[];
    note?: string;
    directionsWait?: string;
}
export type GuideSection =
    { status: string } | { next: GuideNext; stepBefore?: GuideStep; stepAfter?: GuideStep };

export interface GuideInput {
    manifest: GameManifest;
    state: GameState;
    pack?: PackData | undefined;
    spoilers: SpoilerScope;
}

interface Seen {
    state: GameState;
    ctx: EvaluationContext;
}

function heldWord(item: string, { state, ctx }: Seen): HeldWord {
    const held = evaluate({ has: item }, state, ctx);
    return held === 'met' ? 'have' : held === 'unmet' ? 'missing' : 'not read';
}

/* a text goes whole or not at all (CHAT-24) */
const directionsOf = (step: WalkthroughStep) =>
    isLongText(step.text) ? {} : { directions: step.text };

/* Next as its card draws it: at the first level the title alone, its directions once opened */
function nextOf(p: GuideInput, next: NextStep, seen: Seen): GuideNext {
    const { spoilers: scope, manifest, pack } = p;
    const { step } = next;
    const title = isLongText(step.title) ? LONG_TITLE : step.title;
    if (scope.level === 'found') return { title };
    /* CHAT-15: a Hint tap lasts the Walkthrough page's visit, so it is never known here */
    const open = stepHowOpen(scope, { id: step.id, next: true }, false);
    const { where, visited } = nextPlace(scope, next);
    const place = visited && where !== undefined ? manifest.locations[where]?.name : undefined;
    const names = itemNames(manifest, pack?.catalogue);
    const needs = (step.needs ?? []).flatMap(id => {
        const item = names.get(id);
        return item === undefined || isLongText(item) ? [] : [{ item, held: heldWord(id, seen) }];
    });
    return {
        title,
        ...(place !== undefined && boundedName(place) !== undefined ? { place } : {}),
        ...(needs.length > 0 ? { needs } : {}),
        /* the card says it once its directions are open */
        ...(open && !next.tracked ? { note: NOT_RECORDED } : {}),
        ...(open ? directionsOf(step) : { directionsWait: UNOPENED }),
    };
}

/* CHAT-16: a step beside Next, when its chapter names it; undefined for a "?" */
function beside(
    p: GuideInput,
    step: WalkthroughStep | undefined,
    mayDirect: boolean,
    seen: Seen & { found: 'met' | 'unmet' | 'unknown' | 'none' },
): GuideStep | undefined {
    if (!step || isLongText(step.title)) return undefined;
    const { spoilers: scope } = p;
    const view = stepView(
        scope,
        {
            key: spoilerKey.step(step.id),
            found: seen.found === 'none' ? 'unknown' : seen.found,
            revealWhen: step.revealWhen,
            title: step.title,
        },
        seen,
    );
    if (view !== 'shown') return undefined;
    const direct = mayDirect && (scope.level === 'all' || !scope.namesUnseen(step.text));
    return { title: step.title, ...(direct ? directionsOf(step) : {}) };
}

/* within the section's limit: the directions beside Next go first, then those steps */
function fitted(next: GuideNext, before?: GuideStep, after?: GuideStep): GuideSection | null {
    const titleOnly = (s: GuideStep | undefined) => s && { title: s.title };
    const tries: [GuideStep | undefined, GuideStep | undefined][] = [
        [before, after],
        [before, titleOnly(after)],
        [titleOnly(before), titleOnly(after)],
        [undefined, undefined],
    ];
    for (const [b, a] of tries) {
        const section = {
            next,
            ...(b ? { stepBefore: b } : {}),
            ...(a ? { stepAfter: a } : {}),
        };
        if (promptJson(section).length <= PROMPT_LIMITS.guide) return section;
    }
    return null;
}

/** What the guide says of the moment, or null when the level or the game gives nothing to say. */
export function guideSection(p: GuideInput): GuideSection | null {
    const { state, pack, spoilers: scope } = p;
    const walkthrough = pack?.catalogue.walkthrough;
    if (!walkthrough || variantShuffling(state, pack.catalogue) !== 'plain') return null;
    const ctx = createEvaluationContext(pack.catalogue, state);
    const reading = readNext(walkthrough, state, ctx);
    const { chapters } = walkthroughNow(walkthrough, state, ctx);
    if (reading.kind !== 'next') {
        /* no chapter is this story's: that is no walkthrough, not a finished one */
        const finished =
            reading.kind === 'none' &&
            chapters.length > 0 &&
            !walkthroughUnread(walkthrough, state, ctx);
        return finished ? { status: FINISHED } : null;
    }
    const { next } = reading;
    const reach = walkthroughReach(walkthrough, state, ctx);
    const steps = chapters.flatMap(chapter => chapter.steps.map(step => ({ chapter, step })));
    const at = steps.findIndex(s => s.step.id === next.step.id);
    /* Missions draws the chapters up to Next's, and of those ahead the ones the level does */
    const inDrawn = (s: { chapter: WalkthroughChapter; step: WalkthroughStep } | undefined) =>
        s?.chapter.id === next.chapter.id ||
        (s && chapterView(scope, reach, s.chapter, { state, ctx }) !== 'withheld')
            ? s?.step
            : undefined;
    const seen = (step: WalkthroughStep | undefined) => ({
        state,
        ctx,
        found: step ? reach.step(step.id) : ('none' as const),
    });
    const [previous, following] = [steps[at - 1]?.step, inDrawn(steps[at + 1])];
    const isDone = previous !== undefined && getStepStatus(previous, state, ctx) === 'done';
    return fitted(
        nextOf(p, next, { state, ctx }),
        beside(p, previous, isDone, seen(previous)),
        beside(p, following, scope.level === 'all', seen(following)),
    );
}
