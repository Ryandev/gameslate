import { effectiveLandmarkKind, type MapLandmark } from '@mabelguide/sdk';
import { spreadApart } from './map-clusters.js';
import { pinNumber } from './MapPins.js';

/*
 * Where the numbered pins are drawn while the Map groups pins, so that each one's number shows
 * (MAP-514). Pure: points are in viewBox units, and sizes a share of the group radius (40 px).
 */

type Point = { u: number; v: number };

/** Pins closer than this on screen group into a count bubble, below the player's chosen zoom. */
export const GROUP_RADIUS_PX = 40;
/* Two numbered squares' centres keep this far apart: a square and its edge. */
const SQUARE_CLEARANCE_PX = 24;
/** A way out's number is on its door's top left corner (`.number-square.is-corner`), its centre
 * this far left of and above the pin's (`tools/ui-check-number-squares.mjs` measures it). */
export const CORNER_NUMBER_PX = 10;

/** How far left of and above its pin's centre a number is drawn, in viewBox units. */
const numberOffset = (lm: MapLandmark, radius: number) =>
    effectiveLandmarkKind(lm) === 'exit' ? (CORNER_NUMBER_PX / GROUP_RADIUS_PX) * radius : 0;

export interface NumberedSpread {
    /** the pins drawn off their own point, by id: where their centre goes */
    drawnAt: ReadonlyMap<string, Point>;
    /** the centre of every number, for a group's bubble to keep clear of */
    numbers: Point[];
}

export function spreadNumbered(
    pins: ReadonlyArray<Point & { lm: MapLandmark; fixed: boolean }>,
    activeObjectives: Parameters<typeof pinNumber>[1],
    radius: number,
): NumberedSpread {
    /* a "?" pin names no objective (unseenPin), so it has no number and stays where it is */
    const marks = pins
        .filter(p => pinNumber(p.lm, activeObjectives))
        .map(p => {
            const off = numberOffset(p.lm, radius);
            return { id: p.lm.id, u: p.u - off, v: p.v - off, off, fixed: p.fixed };
        });
    const moved = spreadApart(marks, (SQUARE_CLEARANCE_PX / GROUP_RADIUS_PX) * radius);
    const drawnAt = new Map(
        marks.flatMap(({ id, off }) => {
            const at = moved.get(id);
            return at ? [[id, { u: at.u + off, v: at.v + off }] as const] : [];
        }),
    );
    return { drawnAt, numbers: marks.map(m => moved.get(m.id) ?? { u: m.u, v: m.v }) };
}
