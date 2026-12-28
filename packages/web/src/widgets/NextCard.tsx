import type { Walkthrough as WalkthroughData } from '@gameslate/sdk';
import { evaluate, findNextStep, getStepStatus, type WalkthroughReach } from '@gameslate/sdk';
import { useRef, useState } from 'react';
import { prefersReducedMotion } from '../hooks/prefersReducedMotion.js';
import { scroller } from './keepInPlace.js';
import { splitOnNames } from './key-names.js';
import { useSpoilers } from './Spoilers.js';
import { artAllowance, hasArt, type StepArt } from './step-art.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { StepPic } from './StepPic.js';
import { StepDetails, type Shared } from './WalkthroughSteps.js';
import { PassedOver } from './WalkthroughPassedOver.js';

/* the step's area, or its chapter's, or where the player stands, and whether it may be named:
 * visited, or here (SPOILERS-55) */
function nextPlace(scope: SpoilerScope, next: NonNullable<ReturnType<typeof findNextStep>>) {
    const where = next.step.locationId ?? next.chapter.locationId ?? scope.here;
    const visited = where !== undefined && (scope.visited.has(where) || scope.here === where);
    return { where, visited };
}

/* SPOILERS-77: at the middle level the card says where, under SPOILERS-55's visited rule */
function nextPlaceName(
    guide: Shared['guide'],
    scope: SpoilerScope,
    next: NonNullable<ReturnType<typeof findNextStep>>,
): string | undefined {
    const { where, visited } = nextPlace(scope, next);
    return scope.level === 'left' && visited && where !== undefined
        ? guide.locationName(where)
        : undefined;
}

/* SPOILERS-53, SPOILERS-55: how much of Next's picture the level lets be drawn. Before Hint at the
 * first level it is the visited place's whole picture: no spot centred, no ring, never who or
 * what, for the spot and the figure are the answer. */
function nextArt(
    guide: Shared['guide'],
    scope: SpoilerScope,
    next: NonNullable<ReturnType<typeof findNextStep>>,
    open: boolean,
): StepArt | null {
    const { visited } = nextPlace(scope, next);
    const allowed = artAllowance(scope.level, { done: false, next: true }, open, visited);
    if (allowed === 'none') return null;
    const art = guide.stepArt?.(next.step, next.chapter.locationId) ?? null;
    if (allowed === 'full') return art;
    return art?.place ? { place: { ...art.place, at: null }, subjects: [] } : null;
}

/* the nearest edge, but the top of a card taller than its page: its nearest edge is the bottom, past
 * the step's name */
function blockFor(card: HTMLElement): ScrollLogicalPosition {
    const pageHeight = scroller(card)?.clientHeight ?? window.innerHeight;
    return card.getBoundingClientRect().height > pageHeight ? 'start' : 'nearest';
}

/**
 * MISSIONS-53: how the next step's own card, stop or row brings the big card into view. The focus
 * goes with it, so the keys carry on from there (its Hint, its Show on map), and the card is
 * outlined until the focus leaves it: with both on the screen nothing scrolls, and a tap must
 * still be seen to do something.
 */
export function useGoToNext() {
    const ref = useRef<HTMLDivElement>(null);
    const [called, setCalled] = useState(false);
    const goToNext = () => {
        const card = ref.current;
        if (!card) return; /* every step done: no next step is left to be tapped */
        setCalled(true);
        card.focus({ preventScroll: true });
        card.scrollIntoView({
            block: blockFor(card),
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
    };
    return { goToNext, card: { ref, called, onLeave: () => setCalled(false) } };
}

/**
 * What to do next: the step's title over its picture (MISSIONS-42), its directions behind a Hint
 * tap ("Only what I've found") or Show how ("Where to go next", SPOILERS-77), so a glance spoils
 * little. The picture waits for the same tap (SPOILERS-53, 79).
 */
export function NextCard(
    props: Shared & {
        walkthrough: WalkthroughData;
        reach: WalkthroughReach;
        /** Hint has been tapped; the chapter's own card of this step follows it (SPOILERS-59) */
        hinted: boolean;
        onHint: () => void;
        card: ReturnType<typeof useGoToNext>['card'];
    },
) {
    const { scope } = useSpoilers();
    const next = findNextStep(props.walkthrough, props.state, props.ctx);
    if (!next) {
        /* MISSIONS-63, 56: no next step is "finished" only when no step with a condition after the
         * furthest step known done is unread (one before progress can't hold the card for ever) */
        const steps = props.walkthrough.chapters.flatMap(c => c.steps);
        const furthest = steps
            .map(step => getStepStatus(step, props.state, props.ctx))
            .lastIndexOf('done');
        const unread = steps.some(
            (step, i) =>
                i > furthest &&
                step.done !== undefined &&
                evaluate(step.done, props.state, props.ctx) === 'unknown',
        );
        return (
            <div className="guide-next is-done">
                <span className="guide-next-kicker">Walkthrough</span>
                <p className="guide-next-title">
                    {unread
                        ? "Can't read your progress yet."
                        : 'Every step the game tracks is done.'}
                </p>
            </div>
        );
    }
    /* SPOILERS-81: `hinted` is stepHowOpen's answer for this step, made once by the walkthrough */
    const open = props.hinted;
    const art = nextArt(props.guide, scope, next, open);
    const placeName = nextPlaceName(props.guide, scope, next);
    return (
        <div
            ref={props.card.ref}
            className={`guide-next ${hasArt(art) ? 'has-pic' : ''} ${props.card.called ? 'is-called' : ''}`}
            role="group"
            aria-label="Next"
            tabIndex={-1}
            onBlur={props.card.onLeave}
        >
            {hasArt(art) && <StepPic art={art} variant="hero" />}
            {/* the chapter is the open one just below: the box needn't name it */}
            <span className="guide-next-kicker">Next</span>
            <p className="guide-next-title">
                {splitOnNames(next.step.title, props.guide.keyNames).map((run, i) =>
                    run.isName ? (
                        <em key={i} className="key-name">
                            {run.text}
                        </em>
                    ) : (
                        run.text
                    ),
                )}
            </p>
            {placeName && <p className="guide-next-place">{placeName}</p>}
            <PassedOver {...props} steps={next.passedOver} />
            {open && !next.tracked && (
                <p className="guide-next-note">
                    The game doesn’t record this step, so this card stays on it.
                </p>
            )}
            {/* SPOILERS-77: at the middle level what it needs and Show on map stay, the directions wait */}
            {(open || scope.level === 'left') && (
                <StepDetails {...props} chapter={next.chapter} step={next.step} how={open} />
            )}
            {!open && (
                <button type="button" className="guide-act guide-hint" onClick={props.onHint}>
                    {scope.level === 'left' ? 'Show how' : 'Hint'}
                </button>
            )}
        </div>
    );
}
