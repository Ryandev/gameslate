import type { EvaluationContext, GameState } from '@mabelguide/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import { FactLines } from './FactLines.js';
import { NeedItems } from './GuideBits.js';
import type { TileRowFacts } from './tile-row-facts.js';

/* ITEMS-106: the facts of the list row a tapped tile names, as the list draws them (ITEMS-105) */
export function TileRowFactLines(props: {
    facts: TileRowFacts;
    state: GameState;
    ctx: EvaluationContext;
    guide: GuideContext;
}) {
    const { facts, state, ctx, guide } = props;
    return (
        <div className="slot-detail-guide">
            <FactLines
                where={facts.where}
                needsText={facts.needsText}
                needItems={
                    facts.needItems.length > 0 && (
                        <NeedItems guide={guide} needs={facts.needItems} state={state} ctx={ctx} />
                    )
                }
                reward={facts.reward}
                labels={facts.labels}
            />
        </div>
    );
}
