import type {
    EvaluationContext,
    GameState,
    WalkthroughChapter,
    WalkthroughStep,
} from '@mabelguide/sdk';
import { evaluate, spoilerKey, type SpoilerView, type WalkthroughReach } from '@mabelguide/sdk';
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
        /** a step is a find (a "?" until reached); a chapter's title is drawn at level 2 */
        kind?: 'find' | 'title';
    },
    { state, ctx }: Seen,
): SpoilerView {
    const { key, found, revealWhen, title, kind = 'title' } = thing;
    return scope.view(
        key,
        { found, safe: revealWhen ? evaluate(revealWhen, state, ctx) : undefined, kind },
        [title],
    );
}

/**
 * SPOILERS-54: a step not reached is a "?" at both first levels, never left out, so a chapter's
 * steps keep their places. Its pack's reveal and a Reveal press draw it, as for any "?".
 */
export function stepView(
    scope: SpoilerScope,
    thing: Omit<Parameters<typeof guideView>[1], 'kind'>,
    seen: Seen,
): SpoilerView {
    /* a step the game can't track is not reached either: never an empty box (SPOILERS-53) */
    const found = thing.found === 'unknown' ? 'unmet' : thing.found;
    const view = guideView(scope, { ...thing, found, kind: 'find' }, seen);
    return view === 'withheld' ? 'masked' : view;
}

/** Whether a chapter still ahead has a row at this level, by its name. */
export function chapterView(
    scope: SpoilerScope,
    reach: WalkthroughReach,
    c: WalkthroughChapter,
    seen: Seen,
) {
    const found = reach.chapter(c.id);
    const view = guideView(
        scope,
        {
            key: spoilerKey.chapter(c.id),
            found,
            revealWhen: c.revealWhen,
            title: c.title,
            kind: 'find',
        },
        seen,
    );
    /* SPOILERS-54: a chapter ahead is counted, never a "?" row that opens */
    return view === 'masked' ? 'withheld' : view;
}

/* MISSIONS-37: the steps NEXT went past, each as the chapter list draws it at this level */
export function PassedOver(props: Seen & { steps: WalkthroughStep[]; reach: WalkthroughReach }) {
    const { scope } = useSpoilers();
    const rows = props.steps.flatMap(step => {
        const view = stepView(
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
