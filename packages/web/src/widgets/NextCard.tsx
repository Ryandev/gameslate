import type { Walkthrough as WalkthroughData } from '@gameslate/sdk';
import { findNextStep, type WalkthroughReach } from '@gameslate/sdk';
import { useState } from 'react';
import { splitOnNames } from './key-names.js';
import { useSpoilers } from './Spoilers.js';
import { artAllowance, hasArt, type StepArt } from './step-art.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { StepPic } from './StepPic.js';
import { StepDetails, type Shared } from './WalkthroughSteps.js';
import { PassedOver } from './WalkthroughPassedOver.js';

/* SPOILERS-53, SPOILERS-55: how much of Next's picture the level lets be drawn. Before Hint at the
 * first level it is the visited place's whole picture: no spot centred, no ring, never who or
 * what, for the spot and the figure are the answer. */
function nextArt(
    guide: Shared['guide'],
    scope: SpoilerScope,
    next: NonNullable<ReturnType<typeof findNextStep>>,
    open: boolean,
): StepArt | null {
    const where = next.step.locationId ?? next.chapter.locationId ?? scope.here;
    const visited = where !== undefined && (scope.visited.has(where) || scope.here === where);
    const allowed = artAllowance(scope.level, { done: false, next: true }, open, visited);
    if (allowed === 'none') return null;
    const art = guide.stepArt?.(next.step, next.chapter.locationId) ?? null;
    if (allowed === 'full') return art;
    return art?.place ? { place: { ...art.place, at: null }, subjects: [] } : null;
}

/**
 * What to do next: the step's title over its picture (MISSIONS-42), its directions behind a Hint
 * tap so a glance spoils little. The picture waits for Hint at "Only what I've found" (SPOILERS-53).
 */
export function NextCard(
    props: Shared & { walkthrough: WalkthroughData; reach: WalkthroughReach },
) {
    const [shown, setShown] = useState(false);
    const { scope } = useSpoilers();
    const next = findNextStep(props.walkthrough, props.state, props.ctx);
    if (!next) {
        return (
            <div className="guide-next is-done">
                <span className="guide-next-kicker">Walkthrough</span>
                <p className="guide-next-title">Every step the game tracks is done.</p>
            </div>
        );
    }
    /* SPOILERS-54: the directions are open at once below Hint's level */
    const open = shown || scope.level !== 'found';
    const art = nextArt(props.guide, scope, next, open);
    return (
        <div className={`guide-next ${hasArt(art) ? 'has-pic' : ''}`}>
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
            <PassedOver {...props} steps={next.passedOver} />
            {open ? (
                <>
                    {!next.tracked && (
                        <p className="guide-next-note">
                            The game doesn’t record this step, so this card stays on it.
                        </p>
                    )}
                    <StepDetails {...props} chapter={next.chapter} step={next.step} />
                </>
            ) : (
                <button
                    type="button"
                    className="guide-act guide-hint"
                    onClick={() => setShown(true)}
                >
                    Hint
                </button>
            )}
        </div>
    );
}
