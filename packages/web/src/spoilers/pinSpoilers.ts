import {
    cellViewFor,
    cellWithheld,
    effectiveLandmarkKind,
    evaluate,
    findPinArea,
    findPinContextRevealWhen,
    findPinHoldsRevealWhen,
    findPinRevealWhen,
    goalPinVisible,
    isPinFindable,
    placePinMarked,
    spoilerKey,
    spoilerView,
    type CellView,
    type GameState,
    type MapLandmark,
    type MapLayer,
    type PackData,
    type PinCategory,
    type PinRule,
    type SpoilerView,
} from '@mabelguide/sdk';
import { getLandmarkDoneState, isLandmarkHidden } from '../ai/llm.js';
import { isStillAPlace } from '../map/pinDone.js';
import type { SpoilerScope } from './spoiler-scope.js';

/*
 * What the game's spoiler level draws of a map pin (SPOILERS-12): drawn, a "?" pin with no label,
 * context or route, or not at all; and whether its context (what a chest holds) is drawn
 * (SPOILERS-19). The map, the chips and the chat's pins all ask here.
 */

export interface PinSpoilerContext {
    scope: SpoilerScope;
    state: GameState | null;
    pinRules: readonly PinRule[];
    manualDoneForGame: Set<string> | undefined;
    /** the pack's pin categories: one may be a place, not a find (SPOILERS-39) */
    pinCategories: readonly PinCategory[] | undefined;
    /** what the level draws of the pin's layer's cells (MAP-99): see `inLayer`; none, every cell */
    cellView?: CellView;
}

/** The context for the pins of one layer: its cells as the level draws them (MAP-99). */
export function inLayer(c: PinSpoilerContext, layer: MapLayer): PinSpoilerContext {
    return { ...c, cellView: cellViewFor(layer, c.state, c.scope.level) };
}

const resultOf = (c: Parameters<typeof evaluate>[0] | undefined, state: GameState | null) =>
    c === undefined ? undefined : state ? evaluate(c, state) : 'unknown';

/** A pin that's done is found; one with a collected state (or an objective) is a thing to find;
 * the rest (a door, a person) nobody finds. */
function pinFound(lm: MapLandmark, c: PinSpoilerContext) {
    if (getLandmarkDoneState(lm, c.state, c.manualDoneForGame, c.pinRules).done) return 'met';
    const ref = { ...lm, kind: effectiveLandmarkKind(lm) };
    /* SPOILERS-39: the pack says its tracked pins are places (a door), so nobody finds them; one
     * waiting on an objective still is a find */
    const tracked =
        !isStillAPlace(c.pinCategories, lm) &&
        c.state !== null &&
        isPinFindable(ref, c.pinRules, c.state);
    const findable = lm.requiresObjective !== undefined || tracked;
    return findable ? 'unmet' : 'none';
}

/* Whether the pin stays with a cell the level leaves out (MAP-99): only the player's own tick keeps
 * it. What the game ticked goes with its room, so a pack that ticks a pin in a room the Map
 * doesn't draw leaves no tick standing in the empty (#1197). */
function foundForCell(lm: MapLandmark, c: PinSpoilerContext): boolean {
    const done = getLandmarkDoneState(lm, c.state, c.manualDoneForGame, c.pinRules);
    return done.manual && pinFound(lm, c) === 'met';
}

/* MAP-511: a pin that opens a place is in that place's area unless it names another, so it is a
 * spoiler until the place is reached with nothing set by the plugin; an exit keeps the rule it
 * has (it names its own way out). */
const pinAreaOf = (lm: MapLandmark, kind: string, own: string | undefined) =>
    own ?? (kind === 'exit' ? undefined : lm.opensPlace);

/* ... except where Next marks it: at "Where to go next" Next's own pin is named, whatever its
 * place; at "Only what I've found" it stays "?" (MAP-502). */
const namedByNext = (lm: MapLandmark, area: string, scope: SpoilerScope) =>
    scope.level === 'left' &&
    effectiveLandmarkKind(lm) !== 'exit' &&
    lm.opensPlace === area &&
    placePinMarked(lm, scope.nextGoal, () => true);

/** MAP-572: a way out's label as a level checks it, without the name of the reached place it leads to:
 * "Exit to Impa's House" says nothing of Impa to a player who may see the house's own map. */
function wayOutWords(lm: MapLandmark, area: string | undefined, scope: SpoilerScope): string {
    const leadsTo = lm.opensPlace ?? area;
    if (effectiveLandmarkKind(lm) !== 'exit' || leadsTo === undefined) return lm.label;
    const name = scope.reachedName?.(leadsTo);
    return name ? lm.label.replace(name, '') : lm.label;
}

/** Whether the player has been in an area (a location id), the one they are in now included. */
export const areaVisited = (scope: Pick<SpoilerScope, 'here' | 'visited'>, area: string): boolean =>
    area === scope.here || scope.visited.has(area);

/** The area a pin is in: its pack's, or the place it opens (MAP-511). */
const areaOfPin = (lm: MapLandmark, c: Pick<PinSpoilerContext, 'state' | 'pinRules'>) => {
    const ref = { ...lm, kind: effectiveLandmarkKind(lm) };
    return pinAreaOf(lm, ref.kind, c.state ? findPinArea(ref, c.pinRules, c.state) : lm.area);
};

/** SPOILERS-12: whether the pin is in, or leads to, an area that isn't visited: the one its pack
 * names, or the place it opens (MAP-511). */
export function pinAreaUnvisited(
    lm: MapLandmark,
    c: Pick<PinSpoilerContext, 'scope' | 'state' | 'pinRules'>,
): boolean {
    const area = areaOfPin(lm, c);
    return area !== undefined && !areaVisited(c.scope, area);
}

/** The pin's own view: its found state, its pack's reveal, its label's names and its area. */
export function pinSpoilerView(
    lm: MapLandmark,
    locationId: string,
    c: PinSpoilerContext,
): SpoilerView {
    const { scope, state } = c;
    /* MAP-441: a pin standing for a goal waits for Next to name it, for the map and the chat alike */
    if (!goalPinVisible(lm, scope.nextGoal)) return 'withheld';
    /* MAP-99: a pin in a cell the level leaves out goes with it, unless it is found: no name,
     * no "?", for the map, the cards, the chips, the buttons and the model alike. An opened door
     * (MAP-62) is no find, so it goes with its room until the room is entered. */
    if (cellWithheld(c.cellView, lm.cell) && !foundForCell(lm, c)) return 'withheld';
    const ref = { ...lm, kind: effectiveLandmarkKind(lm) };
    const area = areaOfPin(lm, c);
    const nextNames = area !== undefined && namedByNext(lm, area, scope);
    const unvisited = area !== undefined && !areaVisited(scope, area);
    const found = pinFound(lm, c);
    const reveal = state ? findPinRevealWhen(ref, c.pinRules, state) : lm.revealWhen;
    const key = spoilerKey.pin(locationId, lm.id);
    /* Next's own pin is named at "Where to go next" (MAP-511), though its label is the place's name */
    const view = scope.view(
        key,
        { found, safe: resultOf(reveal, state), kind: 'title' },
        nextNames ? [] : [wayOutWords(lm, area, scope)],
    );
    if (view !== 'shown' || !unvisited || nextNames) return view;
    /* SPOILERS-12: in (or leading to) an area not visited, as a name of it would be */
    return spoilerView(scope.level, {
        found,
        kind: 'title',
        namesUnseen: true,
        revealed: scope.isRevealed(key),
    });
}

/**
 * How the Map draws a pin of the floor `c` is for, its pack's own word that it isn't there
 * (MAP-381) counted: the one answer, for the Map and for what points at a pin from elsewhere
 * (ITEMS-105). A pin pointed at (`spotlit`) is drawn whatever its pack says, a "?" where the level
 * keeps it back (SPOILERS-60).
 */
export function pinDrawnView(
    lm: MapLandmark,
    locationId: string,
    c: PinSpoilerContext,
    spotlit = false,
): SpoilerView {
    if (!spotlit && isLandmarkHidden(lm, c.state, c.pinRules)) return 'withheld';
    const view = pinSpoilerView(lm, locationId, c);
    return view === 'withheld' && spotlit ? 'masked' : view;
}

/** Whether a drawn pin's context is drawn too (SPOILERS-19): found, revealed, its pack's context
 * reveal holding, and naming nothing unseen. */
export function pinContextShown(
    lm: MapLandmark,
    locationId: string,
    c: PinSpoilerContext,
): boolean {
    if (lm.context === undefined) return false;
    const ref = { ...lm, kind: effectiveLandmarkKind(lm) };
    const reveal = c.state
        ? findPinContextRevealWhen(ref, c.pinRules, c.state)
        : lm.contextRevealWhen;
    return (
        c.scope.view(
            spoilerKey.pinContext(locationId, lm.id),
            { found: pinFound(lm, c), safe: resultOf(reveal, c.state), kind: 'title' },
            [lm.context],
        ) === 'shown' || c.scope.isRevealed(spoilerKey.pin(locationId, lm.id))
    );
}

/** Whether a drawn pin's `holds` line is drawn too (SPOILERS-45): found, its own reveal holding,
 * or the pin revealed, and naming nothing unseen. A pack that sets no reveal keeps it back until
 * the pin is found: that is what the line is for. */
export function pinHoldsShown(lm: MapLandmark, locationId: string, c: PinSpoilerContext): boolean {
    if (lm.holds === undefined) return false;
    const ref = { ...lm, kind: effectiveLandmarkKind(lm) };
    const reveal = c.state ? findPinHoldsRevealWhen(ref, c.pinRules, c.state) : lm.holdsRevealWhen;
    return (
        c.scope.view(
            spoilerKey.pinHolds(locationId, lm.id),
            {
                found: pinFound(lm, c),
                safe: reveal === undefined ? 'unmet' : resultOf(reveal, c.state),
                kind: 'title',
            },
            [lm.holds],
        ) === 'shown' || c.scope.isRevealed(spoilerKey.pin(locationId, lm.id))
    );
}

/** The pin as a level draws it: its context and `holds` line left out when not drawn. */
export function pinAsShown(lm: MapLandmark, locationId: string, c: PinSpoilerContext): MapLandmark {
    const dropContext = lm.context !== undefined && !pinContextShown(lm, locationId, c);
    const dropHolds = lm.holds !== undefined && !pinHoldsShown(lm, locationId, c);
    if (!dropContext && !dropHolds) return lm;
    const { context, holds, ...rest } = lm;
    return {
        ...rest,
        ...(context !== undefined && !dropContext ? { context } : {}),
        ...(holds !== undefined && !dropHolds ? { holds } : {}),
    };
}

/** SPOILERS-44: a pin handed over from outside the Map (a chip, a checklist row) as the Map draws
 * it, with its own floor's cells. */
export function pinAsShownOnMap(
    lm: MapLandmark,
    layers: readonly MapLayer[],
    p: {
        state: GameState;
        spoilers: SpoilerScope;
        pack?: PackData;
        manualDoneForGame?: Set<string>;
    },
): MapLandmark {
    const c = {
        scope: p.spoilers,
        state: p.state,
        pinRules: p.pack?.catalogue.pinRules ?? [],
        manualDoneForGame: p.manualDoneForGame,
        pinCategories: p.pack?.catalogue.pinCategories,
    };
    const layer = layers.find(l => l.landmarks.some(m => m.id === lm.id));
    return pinAsShown(lm, p.state.locationId, layer ? inLayer(c, layer) : c);
}

/** A pin another place may name (a pin's links, the chat): drawn by name, or routed to by the
 * player; undefined while the level keeps it back. */
export function pinAsNamed(
    lm: MapLandmark,
    locationId: string,
    c: PinSpoilerContext,
    spotlit: boolean,
): MapLandmark | undefined {
    if (!spotlit && pinSpoilerView(lm, locationId, c) !== 'shown') return undefined;
    return pinAsShown(lm, locationId, c);
}

/** What a pin the level keeps back is called (SPOILERS-60): the Map's own "?". */
export const HELD_PIN_NAME = '?';

/** SPOILERS-60: the one answer to "what is this pin called here": its label where the level
 * draws it by name, else "?". A route, a toast and a banner all ask here, never the label. */
export function pinNameAtLevel(lm: MapLandmark, locationId: string, c: PinSpoilerContext): string {
    return pinSpoilerView(lm, locationId, c) === 'shown' ? lm.label : HELD_PIN_NAME;
}

/** `pinNameAtLevel` for the pin with this id on any of the map's floors, with its own floor's
 * cells; undefined when no floor has it (a note of the player's, a pin of another place). */
export function pinNameOnMap(
    id: string,
    layers: readonly MapLayer[],
    locationId: string,
    c: PinSpoilerContext,
): string | undefined {
    for (const layer of layers) {
        const lm = layer.landmarks.find(m => m.id === id);
        if (lm) return pinNameAtLevel(lm, locationId, inLayer(c, layer));
    }
    return undefined;
}

/** What a screen builds its pin names from: the game's state is the one thing that comes later. */
export type PinNameBase = Omit<PinSpoilerContext, 'state' | 'cellView'>;

/** `pinNameAtLevel` for the app's own state (SPOILERS-70): no game loaded, nothing is named. */
export function pinNameWhenLoaded(
    lm: MapLandmark,
    state: GameState | null,
    base: PinNameBase,
): string {
    return state ? pinNameAtLevel(lm, state.locationId, { ...base, state }) : HELD_PIN_NAME;
}

/** `pinNameOnMap` for the app's own state and map: undefined until both are loaded. */
export function pinNameOnMapWhenLoaded(
    id: string,
    map: { layers: readonly MapLayer[] } | undefined,
    state: GameState | null,
    base: PinNameBase,
): string | undefined {
    return map && state
        ? pinNameOnMap(id, map.layers, state.locationId, { ...base, state })
        : undefined;
}

/** The drawn pins a route may go through: never a "?" pin (SPOILERS-12: no route). */
export function pinsToRoute(
    drawn: readonly MapLandmark[],
    unseen: ReadonlySet<string>,
): MapLandmark[] {
    return drawn.filter(lm => !unseen.has(lm.id));
}

/** A "?" pin: where it is and its kind, nothing that names it (SPOILERS-12). */
export function unseenPin(lm: MapLandmark): MapLandmark {
    return {
        id: lm.id,
        label: '?',
        world: lm.world,
        kind: effectiveLandmarkKind(lm),
        ...(lm.category ? { category: lm.category } : {}),
        /* MAP-442: what Next names rings it while it is still a "?" */
        ...(lm.goal ? { goal: lm.goal } : {}),
        /* MAP-510, MAP-504: the place it opens or stands for is not a name: it keeps the pin out of
         * a count bubble and keeps "you are here" on it */
        ...(lm.opensPlace ? { opensPlace: lm.opensPlace } : {}),
        ...(lm.standsFor ? { standsFor: lm.standsFor } : {}),
    };
}
