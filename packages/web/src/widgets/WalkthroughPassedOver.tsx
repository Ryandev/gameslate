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
