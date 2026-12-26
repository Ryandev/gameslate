import type { Walkthrough as WalkthroughData } from '@gameslate/sdk';
import { findNextStep, type WalkthroughReach } from '@gameslate/sdk';
import { useState } from 'react';
import { splitOnNames } from './key-names.js';
import { useSpoilers } from './Spoilers.js';
import { hasArt, mayShowArt } from './step-art.js';
import { StepPic } from './StepPic.js';
import { StepDetails, type Shared } from './WalkthroughSteps.js';
import { PassedOver } from './WalkthroughPassedOver.js';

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
    const art = mayShowArt(scope.level, { done: false, next: true }, shown)
        ? props.guide.stepArt?.(next.step, next.chapter.locationId)
        : null;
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
            {shown ? (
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
