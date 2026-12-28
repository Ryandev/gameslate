import { useState, type ReactNode } from 'react';
import { stepHowKey, stepHowOpen } from './step-how.js';
import { useSpoilers } from './Spoilers.js';

/** Where a quest's Show how is remembered: `how:detail:<id>`, apart from a step's `how:<step id>`. */
export const detailHowId = (id: string) => `detail:${id}`;

/**
 * SPOILERS-81: a quest's or a timeline entry's `detail` tells how to do it, so it waits behind the
 * same Show how a walkthrough step has, asked of the same `stepHowOpen`. A done one has nothing
 * left to spoil. Its Where, Needs, Reward and time are drawn beside it, not through this.
 */
export function DetailHow(props: {
    id: string;
    done: boolean;
    /** the button takes the row's width, as the detail does with no facts above it */
    wide?: boolean;
    children: ReactNode;
}) {
    const { scope, reveal } = useSpoilers();
    const [hinted, setHinted] = useState(false);
    const id = detailHowId(props.id);
    if (stepHowOpen(scope, { id, next: !props.done }, hinted)) return props.children;
    const left = scope.level === 'left';
    return (
        <button
            type="button"
            className={
                props.wide ? 'guide-act guide-hint goal-item-detail' : 'guide-act guide-hint'
            }
            onClick={() => (left ? reveal(stepHowKey(id)) : setHinted(true))}
        >
            {left ? 'Show how' : 'Hint'}
        </button>
    );
}
