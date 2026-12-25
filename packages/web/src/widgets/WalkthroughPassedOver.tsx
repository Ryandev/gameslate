import type { EvaluationContext, GameState, WalkthroughStep } from '@gameslate/sdk';
import { evaluate, spoilerKey, type SpoilerView, type WalkthroughReach } from '@gameslate/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { UnseenRow, useSpoilers } from './Spoilers.js';

interface Seen {
    state: GameState;
    ctx: EvaluationContext;
}

/* SPOILERS-10: a chapter or step is seen once reached, or its pack's reveal holds */
export function guideView(
    scope: SpoilerScope,
    thing: {
        key: string;
        found: ReturnType<WalkthroughReach['step']>;
        revealWhen: WalkthroughStep['revealWhen'];
        title: string;
    },
    { state, ctx }: Seen,
): SpoilerView {
    const { key, found, revealWhen, title } = thing;
    return scope.view(
        key,
        { found, safe: revealWhen ? evaluate(revealWhen, state, ctx) : undefined, kind: 'title' },
        [title],
    );
}

/* SPOILERS-48: being next is not "reached", and the title is not matched against the names kept
 * back (it names what the player has yet to find, so that would mask it in every pack): only the
 * pack's own revealWhen holds the next step back */
export function nextStepView(
    scope: SpoilerScope,
    step: Pick<WalkthroughStep, 'id' | 'revealWhen'>,
    { state, ctx }: Seen,
): SpoilerView {
    return scope.view(
        spoilerKey.step(step.id),
        {
            found: 'unknown',
            safe: step.revealWhen ? evaluate(step.revealWhen, state, ctx) : undefined,
            kind: 'title',
        },
        [],
    );
}

/* MISSIONS-37: the steps NEXT went past, each as the chapter list draws it at this level */
export function PassedOver(props: Seen & { steps: WalkthroughStep[]; reach: WalkthroughReach }) {
    const { scope } = useSpoilers();
    const rows = props.steps.flatMap(step => {
        const view = guideView(
            scope,
            {
                key: spoilerKey.step(step.id),
                found: props.reach.step(step.id),
                revealWhen: step.revealWhen,
                title: step.title,
            },
            props,
        );
        return view === 'withheld' ? [] : [{ step, view }];
    });
    if (rows.length === 0) return null;
    return (
        <div className="guide-next-passed">
            <span className="guide-next-passed-label">On the way:</span>
            <ul>
                {rows.map(({ step, view }) => (
                    <li key={step.id}>
                        {view === 'masked' ? (
                            <UnseenRow revealKey={spoilerKey.step(step.id)} />
                        ) : (
                            step.title
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
}
