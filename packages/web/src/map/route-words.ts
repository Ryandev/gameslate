import {
    createEvaluationContext,
    variantShuffling,
    type GameState,
    type MapTrail,
    type PackData,
} from '@mabelguide/sdk';
import { shortenChipText } from '../ai/llm.js';
import { HELD_PIN_NAME } from '../spoilers/pinSpoilers.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { nextNaming } from './nextMark.js';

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
export const sentStops = (
    stops: readonly RouteStop[],
    placeId: string | undefined,
): MapTrail['waypoints'] =>
    stops.map(s => ({
        landmarkId: s.id,
        world: s.world,
        layerId: s.layerId,
        ...(placeId === undefined ? {} : { placeId }),
        ...(s.onMap ? {} : { label: s.label }),
    }));

/** A route to one pin of the map goes as the word "Wayfind"; any other keeps the words it has. */
export const sentLabel = (label: string, stops: readonly RouteStop[]): string =>
    stops.length === 1 && stops[0]?.onMap === true ? WAYFIND_WORD : label;

/** The words of a reply's "Set waypoint" button. A pin the level keeps back is offered only because
 * the player tapped it, and is named as the Map names it: no name on the button, "?" as its target
 * (SPOILERS-69), whatever label the model gave. */
export function waypointWords(
    t: { label: string; shown?: boolean },
    modelLabel: string | undefined,
): { label: string; targetName: string } {
    if (t.shown === false) return { label: 'Set waypoint', targetName: HELD_PIN_NAME };
    const own = modelLabel?.trim();
    return {
        label: shortenChipText(
            own && /^set waypoint/i.test(own) ? own : `Set waypoint to ${t.label}`,
            36,
        ),
        targetName: t.label,
    };
}

/** A reply's waypoint button once its route is on: "View waypoint: <name>" (`mapShown`) or
 * "Waypoint set: <name>"; a held pin ("?") is no name, so no colon (SPOILERS-73). */
export function activeWaypointWords(targetName: string, mapShown: boolean): string {
    const lead = mapShown ? 'View waypoint' : 'Waypoint set';
    return targetName === HELD_PIN_NAME ? lead : `${lead}: ${targetName}`;
}

/** The pin Next names on a screen and its step's title, which Next's card shows (SPOILERS-66). */
export interface NextNaming {
    pinId: string;
    title: string;
    /** the place of Next's step, the place the step is read in where it names none (SPOILERS-75) */
    placeId?: string;
}

/** A pin a route goes to: pin ids are unique only within their place (SPOILERS-75). */
export interface PinAt {
    pinId: string;
    /** the place the pin is in; undefined while none is known */
    placeId: string | undefined;
}

/** Whether `pin` is the pin Next names: the same id in the same place. */
export function isNextPin(pin: PinAt, next: NextNaming | null): next is NextNaming {
    if (next?.pinId !== pin.pinId) return false;
    return next.placeId === pin.placeId;
}

/** What a route to one pin reads as, at this screen's level: "Wayfind: <name>"; where the level
 * holds the pin back, "Wayfind: <the step's title>" if Next names it (the same id in the same
 * place), else "Wayfinding" alone (SPOILERS-66, 67, 75). */
export function wayfindWords(name: string, pin: PinAt, next: NextNaming | null): string {
    if (name !== HELD_PIN_NAME) return `${WAYFIND_WORD}: ${name}`;
    return isNextPin(pin, next) ? `${WAYFIND_WORD}: ${next.title}` : 'Wayfinding';
}

/** A toast for a route to one pin: "Wayfinding to <name>" (`sentTo`: "Waypoint sent to Map:
 * <name>"), the held-back pin as `wayfindWords` says it. */
export function routeToast(
    kind: 'to' | 'sentTo',
    name: string,
    pin: PinAt | undefined,
    next: NextNaming | null,
): string {
    const lead = kind === 'to' ? 'Wayfinding' : 'Waypoint sent to Map';
    if (name !== HELD_PIN_NAME) return kind === 'to' ? `${lead} to ${name}` : `${lead}: ${name}`;
    return pin !== undefined && isNextPin(pin, next) ? wayfindWords(name, pin, next) : lead;
}

/** What a screen's banner says of a route; `nameOf` is that screen's `pinNameOnMap`. A pin that
 * screen does not know (`nameOf` undefined) is named by the stop's own label, which a sender puts
 * there only when its level names the pin (SPOILERS-64); without one it reads as held back. */
export function routeBanner(
    trail: MapTrail,
    nameOf: (pinId: string) => string | undefined,
    next: NextNaming | null,
): string {
    const pins = trail.waypoints.flatMap(w => (w.landmarkId === undefined ? [] : [w]));
    const last = pins.at(-1);
    if (trail.label === WAYFIND_WORD && last?.landmarkId !== undefined) {
        const name = nameOf(last.landmarkId) ?? last.label ?? HELD_PIN_NAME;
        return wayfindWords(name, { pinId: last.landmarkId, placeId: last.placeId }, next);
    }
    return pins.some(w => w.landmarkId !== undefined && nameOf(w.landmarkId) === HELD_PIN_NAME)
        ? ROUTE_WORD
        : trail.label;
}

/** `chipLabel` for the stops a reply can route to, as the reply's `trailChip` field. The pin Next
 * names is read from the sender's own walkthrough state (SPOILERS-71). */
export function chipFor(
    trail: MapTrail | null,
    targets: ReadonlyMap<string, { label: string; shown?: boolean }>,
    sender: { pack?: Pick<PackData, 'catalogue'>; state: GameState | null; spoilers: SpoilerScope },
): { trailChip?: string } {
    const chip =
        trail &&
        chipLabel(
            trail,
            id => {
                const t = targets.get(id);
                return t?.shown === false ? HELD_PIN_NAME : t?.label;
            },
            () => senderNext(sender),
            sender.state?.locationId,
        );
    return chip === undefined || chip === null ? {} : { trailChip: chip };
}

/** What Next names at the sender's level, on the place the sender is in. */
function senderNext(sender: Parameters<typeof chipFor>[2]): NextNaming | null {
    const { pack, state, spoilers } = sender;
    if (!pack || !state) return null;
    return nextNaming({
        walkthrough: pack.catalogue.walkthrough,
        shuffling: variantShuffling(state, pack.catalogue),
        state,
        ctx: createEvaluationContext(pack.catalogue, state),
        scope: spoilers,
        shownLocationId: state.locationId,
    });
}

/** The chat chip for a one-pin route, said at the sender's level (SPOILERS-63, 71): "Route to
 * <name>" where its level names the pin, else as `wayfindWords` says a held pin. Any other route
 * keeps its own label (undefined here). */
export function chipLabel(
    trail: MapTrail,
    nameOf: (pinId: string) => string | undefined,
    nextOf: () => NextNaming | null,
    placeId?: string,
): string | undefined {
    const last = trail.waypoints.at(-1)?.landmarkId;
    if (trail.label !== WAYFIND_WORD || last === undefined) return undefined;
    const name = nameOf(last);
    return name === undefined || name === HELD_PIN_NAME
        ? wayfindWords(HELD_PIN_NAME, { pinId: last, placeId }, nextOf())
        : `Route to ${name}`;
}
