import type { MapTrail } from '@gameslate/sdk';
import { HELD_PIN_NAME } from '../spoilers/pinSpoilers.js';

/*
 * The words of a route (SPOILERS-61, SPOILERS-62). A route sent to the other screens names no pin:
 * a one-pin route's label is `WAYFIND_WORD` and its stop has no label, and each screen says the
 * pin's name as its own level does.
 */

export const WAYFIND_WORD = 'Wayfind';
export const ROUTE_WORD = 'Route';

/** A stop of a route the chat makes: a pin of the map's floors, a note or a live NPC. */
interface RouteStop {
    id: string;
    label: string;
    world: [number, number, number];
    layerId: string;
    onMap?: true;
}

/** The stops as sent to the other screens: a pin of the map by its id alone, anything else
 * (a note of the player's, a live NPC) with its own label (SPOILERS-62). */
export const sentStops = (stops: readonly RouteStop[]): MapTrail['waypoints'] =>
    stops.map(s => ({
        landmarkId: s.id,
        world: s.world,
        layerId: s.layerId,
        ...(s.onMap ? {} : { label: s.label }),
    }));

/** A route to one pin of the map goes as the word "Wayfind"; any other keeps the words it has. */
export const sentLabel = (label: string, stops: readonly RouteStop[]): string =>
    stops.length === 1 && stops[0]?.onMap === true ? WAYFIND_WORD : label;

/** What a screen's banner says of a route; `nameOf` is that screen's `pinNameOnMap`. A pin that
 * screen does not know (`nameOf` undefined) is named by the stop's own label, which a sender puts
 * there only when its level names the pin (SPOILERS-64); without one it reads as held back. */
export function routeBanner(
    trail: MapTrail,
    nameOf: (pinId: string) => string | undefined,
): string {
    const pins = trail.waypoints.flatMap(w => (w.landmarkId === undefined ? [] : [w]));
    const last = pins.at(-1);
    if (trail.label === WAYFIND_WORD && last?.landmarkId !== undefined) {
        return `${WAYFIND_WORD}: ${nameOf(last.landmarkId) ?? last.label ?? HELD_PIN_NAME}`;
    }
    return pins.some(w => w.landmarkId !== undefined && nameOf(w.landmarkId) === HELD_PIN_NAME)
        ? ROUTE_WORD
        : trail.label;
}

/** `chipLabel` for the stops a reply can route to, as the reply's `trailChip` field. */
export function chipFor(
    trail: MapTrail | null,
    targets: ReadonlyMap<string, { label: string; shown?: boolean }>,
): { trailChip?: string } {
    const chip =
        trail &&
        chipLabel(trail, id => {
            const t = targets.get(id);
            return t?.shown === false ? HELD_PIN_NAME : t?.label;
        });
    return chip === undefined || chip === null ? {} : { trailChip: chip };
}

/** The chat chip for a one-pin route, said at the sender's level (SPOILERS-63): "Route to <name>"
 * where its level names the pin, else "Wayfind: ?". Any other route keeps its own label
 * (undefined here). */
export function chipLabel(
    trail: MapTrail,
    nameOf: (pinId: string) => string | undefined,
): string | undefined {
    const last = trail.waypoints.at(-1)?.landmarkId;
    if (trail.label !== WAYFIND_WORD || last === undefined) return undefined;
    const name = nameOf(last);
    return name === undefined || name === HELD_PIN_NAME
        ? `${WAYFIND_WORD}: ${HELD_PIN_NAME}`
        : `Route to ${name}`;
}
