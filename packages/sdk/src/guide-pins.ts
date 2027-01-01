import type { EvaluationContext } from './condition.js';
import { guideSections } from './guide.js';
import { type ReferenceEntry, type ReferenceSection } from './guide-schema.js';
import { findRowPin, type LabelledRowPins } from './row-pins.js';
import type { GameState } from './types-schema.js';

/* The guide's side of row-pins.ts: which pin an entry shows, and every list a catalogue gives. */

/** The pin an entry's Show on map opens now: its `pins`' first that holds, else its own `pinId`. */
export function findEntryPin(
    entry: Pick<ReferenceEntry, 'pins' | 'pinId' | 'locationId'>,
    state: GameState | null,
    ctx: EvaluationContext,
): { pinId: string; locationId?: string | undefined } | null {
    if (entry.pins) return state && findRowPin(entry.pins, state, ctx);
    return entry.pinId === undefined ? null : { pinId: entry.pinId, locationId: entry.locationId };
}

/** Every list of pins a catalogue's missions and guide entries give, for `rowPinProblems`. */
export function catalogueRowPins(cat: {
    missions: readonly { id: string; pins?: LabelledRowPins['pins'] | undefined }[];
    reference: ReferenceSection[];
    itemGuide?: ReferenceEntry[] | undefined;
}): LabelledRowPins[] {
    return [
        ...cat.missions.map(m => ({ where: `mission ${m.id}`, pins: m.pins ?? [] })),
        ...guideSections(cat.reference, cat.itemGuide).flatMap(sec =>
            sec.entries.map(e => ({ where: `reference ${sec.id}/${e.id}`, pins: e.pins ?? [] })),
        ),
    ].filter(row => row.pins.length > 0);
}
