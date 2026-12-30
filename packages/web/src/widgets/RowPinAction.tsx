import type { EvaluationContext, GameState, ReferenceEntry, RowPin } from '@mabelguide/sdk';
import { findEntryPin, findRowPin } from '@mabelguide/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import { PinAction } from './GuideBits.js';

/* The guide's Show on map button for a row that chooses its pin from the live state. */

/** A mission's or timeline entry's, on a line of its own under the row (MISSIONS-55, MISSIONS-56). */
export function RowPinAction(props: {
    guide: GuideContext | undefined;
    pins: readonly RowPin[] | undefined;
    state: GameState | null | undefined;
    ctx: EvaluationContext | null | undefined;
}) {
    const { guide, state, ctx } = props;
    const pin = state && ctx ? findRowPin(props.pins, state, ctx) : null;
    if (!guide || !pin) return null;
    return (
        <div className="guide-acts goal-item-acts">
            <PinAction guide={guide} pinId={pin.pinId} locationId={pin.locationId} />
        </div>
    );
}

/** An item's or Ref entry's: its `pins`, else its one `pinId` (ITEMS-91). */
export function EntryPinAction(props: {
    guide: GuideContext;
    entry: Pick<ReferenceEntry, 'pins' | 'pinId' | 'locationId'>;
    state: GameState | null;
    ctx: EvaluationContext;
}) {
    const pin = findEntryPin(props.entry, props.state, props.ctx);
    return <PinAction guide={props.guide} pinId={pin?.pinId} locationId={pin?.locationId} />;
}
