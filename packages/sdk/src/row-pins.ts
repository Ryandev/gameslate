import { z } from 'zod';
import {
    ConditionSchema,
    evaluate,
    PackConditionSchema,
    type Condition,
    type EvaluationContext,
} from './condition.js';
import { boundedId, STATE_LIMITS } from './state/state-limits.js';
import type { GameState } from './types.js';

/*
 * Where a row's next part is (MISSIONS-55, ITEMS-91): a list of map pins tried in order, the first
 * whose `when` holds. A trade quest's row points at whoever wants what the player holds now, an
 * item's card at the one still to take. A pin is named as a walkthrough step names it.
 */

const MAX_ROW_PINS = 40;

export const RowPinsSchema = z
    .array(
        z
            .object({
                /** absent: always holds, so it ends the list */
                when: PackConditionSchema.optional(),
                pinId: z.string().min(1),
                locationId: z.string().min(1),
            })
            .strict(),
    )
    .min(1)
    .max(MAX_ROW_PINS);

/** `RowPinsSchema` with a view's bounds: a pack's views come from its sandboxed code, after its
 * catalogue's names are resolved, so a `when` here holds no `{ ref }`. */
export const ViewRowPinsSchema = z
    .array(
        z
            .object({
                when: ConditionSchema.refine(
                    c => JSON.stringify(c).length <= STATE_LIMITS.textChars,
                    { message: `more than ${STATE_LIMITS.textChars} characters of condition` },
                ).optional(),
                pinId: boundedId().min(1),
                locationId: boundedId().min(1),
            })
            .strict(),
    )
    .min(1)
    .max(MAX_ROW_PINS);

export type RowPin = z.infer<typeof RowPinsSchema>[number];

/** The pin to show now: the first whose `when` is met. One that reads unknown is passed over, since
 * a wrong place is worse than none. */
export function findRowPin(
    pins: readonly RowPin[] | undefined,
    state: GameState,
    ctx: EvaluationContext,
): RowPin | null {
    return pins?.find(p => !p.when || evaluate(p.when, state, ctx) === 'met') ?? null;
}

/** A row's pins, each named for the pack check's messages. */
export interface LabelledRowPins {
    where: string;
    pins: readonly RowPin[];
}

export const rowPinSites = (
    where: string,
    pins: readonly RowPin[] | undefined,
): Array<[string, Condition]> =>
    (pins ?? []).flatMap((p, i): Array<[string, Condition]> =>
        p.when ? [[`${where}.pins[${i}].when`, p.when]] : [],
    );

/** A pin after one that always holds is never reached. */
export function rowPinOrderProblems({ where, pins }: LabelledRowPins): string[] {
    const always = pins.findIndex(p => !p.when);
    return always >= 0 && always < pins.length - 1
        ? [`${where}: pins[${always}] has no when, so the pins after it are never shown`]
        : [];
}

/** The pins a built map holds, per place. */
export interface PlacePins {
    locationId: string;
    pinIds: readonly string[];
}

/**
 * One problem for each row pin that no map has. A map can be built on the player's PC, so the pack
 * check can't see its pins: a pack's own test passes the maps it builds (MISSIONS-57).
 */
export function rowPinProblems(
    rows: readonly LabelledRowPins[],
    places: readonly PlacePins[],
): string[] {
    const known = new Map<string, Set<string>>();
    for (const { locationId, pinIds } of places)
        known.set(locationId, new Set([...(known.get(locationId) ?? []), ...pinIds]));
    return rows.flatMap(({ where, pins }) =>
        pins.flatMap(({ locationId, pinId }) => {
            const here = known.get(locationId);
            if (!here) return [`${where}: no place "${locationId}"`];
            return here.has(pinId) ? [] : [`${where}: "${locationId}" has no pin "${pinId}"`];
        }),
    );
}
