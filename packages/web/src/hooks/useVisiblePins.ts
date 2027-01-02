import { useMemo, useState } from 'react';
import {
    cellViewFor,
    effectiveLandmarkKind,
    goalPinVisible,
    type CellView,
    type MapLandmark,
    type MapLayer,
} from '@mabelguide/sdk';
import { getLandmarkDoneState, isLandmarkHidden } from '../ai/llm.js';
import { foughtBossPins } from '../map/bossPins.js';
import { destinationLandmark, isSpotlit, noteLayer } from '../map/map-focus.js';
import { nudgeHighlightFor, routeWaypointsFor } from '../map/MapLayers.js';
import type { MapPanelProps } from '../map/map-types.js';
import { noteLandmark } from '../map/MapPins.js';
import type { MapView3D } from '../map/map-projection.js';
import { nextLiveActor } from '../map/nextMark.js';
import { goalStandIns } from '../map/nextStandIns.js';
import { placeMarksOf } from '../map/placeMarks.js';
import {
    categoryShownFor,
    hiddenByLiveActors,
    isPinVisible,
    type PinVisibilityContext,
} from '../map/pinVisibility.js';
import { useLiveActors } from './useLiveActors.js';
import { partnersOnMap } from '../partners.js';
import { isSharedFloor, ownFloors } from '../session/sharedLayers.js';
import {
    pinAsNamed,
    pinAsShown,
    pinContextShown,
    pinDrawnView,
    pinHoldsShown,
    pinSpoilerView,
    unseenPin,
} from '../spoilers/pinSpoilers.js';
import { useSpoilers } from '../widgets/Spoilers.js';
import type { useMapView } from './useMapView.js';

/**
 * SPOILERS-12: a pin the level keeps back is left out, or drawn as a "?" whose tap opens a card
 * with its Reveal and nothing else (SPOILERS-13); a routed pin is the player's own ask.
 */
/** A drawn pin with a line the level holds back, and which line it is (SPOILERS-24, SPOILERS-45). */
export interface HeldPinText {
    lm: MapLandmark;
    field: 'context' | 'holds';
}

function usePinsAsSeen(
    passed: readonly MapLandmark[],
    p: Pick<
        MapPanelProps,
        'gameState' | 'manualDoneForGame' | 'pinRules' | 'locationId' | 'pinCategories'
    >,
    isSpotlighted: (lm: MapLandmark) => boolean,
    cellView: CellView,
) {
    const { scope } = useSpoilers();
    const [open, setOpen] = useState<string | null>(null);
    const sc = {
        scope,
        state: p.gameState,
        pinRules: p.pinRules,
        manualDoneForGame: p.manualDoneForGame,
        cellView,
        pinCategories: p.pinCategories,
    };
    /* a spotlit pin is drawn, a goal pin NEXT does not name stays out (MAP-441) */
    const spotlit = (lm: MapLandmark) => isSpotlighted(lm) && goalPinVisible(lm, scope.nextGoal);
    /* SPOILERS-60: a routed pin is still where the route goes, and still a "?" if the level holds
     * its name back: the route never names it */
    const spotlightView = (lm: MapLandmark) => {
        const view = pinSpoilerView(lm, p.locationId, sc);
        return view === 'withheld' && spotlit(lm) ? 'masked' : view;
    };
    const viewed = passed.map(lm => ({
        lm,
        view: pinDrawnView(lm, p.locationId, sc, spotlit(lm)),
    }));
    const ids = new Set(viewed.filter(v => v.view === 'masked').map(v => v.lm.id));
    const landmarks = viewed.flatMap(({ lm, view }) =>
        view === 'withheld'
            ? []
            : [view === 'masked' ? unseenPin(lm) : pinAsShown(lm, p.locationId, sc)],
    );
    return {
        landmarks,
        /** what NEXT names for the goal pins, for the pins to be ringed (MAP-442) */
        nextGoal: scope.nextGoal,
        /** the pins that open places: Next's, and the player's (MAP-502, MAP-504) */
        placeMarks: placeMarksOf(scope, p.locationId),
        /** how the level views a pin that passed the filters: shown, masked ("?") or withheld */
        viewOf: spotlightView,
        unseen: { ids, open: open !== null && ids.has(open) ? open : null, setOpen },
        /** a pin of this floor as a link may name it, or undefined while it's kept back */
        named: (lm: MapLandmark) => pinAsNamed(lm, p.locationId, sc, spotlit(lm)),
        /** a pin of this floor as its card may say it: a held-back context left out (MAP-103) */
        asShown: (lm: MapLandmark) => pinAsShown(lm, p.locationId, sc),
        /** SPOILERS-24: a drawn pin whose context the level holds back, as it is with it;
         * SPOILERS-45: else one whose `holds` line it holds back (the context first) */
        heldContext: (id: string): HeldPinText | undefined => {
            const lm = viewed.find(v => v.lm.id === id && v.view === 'shown')?.lm;
            if (lm === undefined) return undefined;
            if (lm.context !== undefined && !pinContextShown(lm, p.locationId, sc))
                return { lm, field: 'context' };
            if (lm.holds !== undefined && !pinHoldsShown(lm, p.locationId, sc))
                return { lm, field: 'holds' };
            return undefined;
        },
    };
}

/** What decides whether a pin shows: its category and the level's view of its cell (MAP-99). */
function usePinFilters(
    p: Parameters<typeof categoryShownFor>[0] & Pick<MapPanelProps, 'gameState'>,
    layer: MapLayer,
) {
    const { scope } = useSpoilers();
    return {
        categoryShown: categoryShownFor(p),
        cellView: cellViewFor(layer, p.gameState, scope.level),
    };
}

/** The player's own notes on this floor: by the note settings, not by any cell; routed to, always. */
function visibleNotes(
    p: Pick<
        MapPanelProps,
        | 'gameState'
        | 'manualDoneForGame'
        | 'pinRules'
        | 'mapOptions'
        | 'customPinsForLocation'
        | 'mapConfig'
    >,
    layer: MapLayer,
    isSpotlighted: (lm: MapLandmark) => boolean,
) {
    const { gameState, manualDoneForGame, pinRules, mapOptions } = p;
    return p.customPinsForLocation.filter(cp => {
        if (noteLayer(cp, p.mapConfig.layers).id !== layer.id) return false;
        const synth = noteLandmark(cp);
        if (isSpotlighted(synth)) return true;
        if (mapOptions.showCustomNotes === false) return false;
        const done = getLandmarkDoneState(synth, gameState, manualDoneForGame, pinRules);
        return !(done.done && mapOptions.hideCompleted);
    });
}

/**
 * MAP-399: the goal's own pin is left out where a live actor is drawn in its room instead: the
 * mark goes to the live actor of its name nearest it (`carrier`), and with none the pin is kept.
 * MAP-575: a boss's pin that has stepped back for its live boss gives it the mark too.
 */
function nextStandIn(
    p: Pick<MapPanelProps, 'mapOptions' | 'nextPinId'>,
    layer: MapLayer,
    ctx: PinVisibilityContext,
    actors: Pick<ReturnType<typeof useLiveActors>, 'npcs' | 'enemies'> & { view: MapView3D },
) {
    const goal = nextGoalPin(p, layer);
    const [boss] = (goal && foughtBossPins([goal], actors.enemies, actors.view).get(goal.id)) ?? [];
    if (boss !== undefined)
        return { goal, carrier: actors.enemies.find(e => e.id === boss), kept: undefined };
    const covered = goal !== undefined && hiddenByLiveActors(goal, ctx);
    const from = goal && effectiveLandmarkKind(goal) === 'npc' ? actors.npcs : actors.enemies;
    const carrier = covered && goal ? nextLiveActor(goal, from) : undefined;
    return { goal, carrier, kept: covered && carrier === undefined ? goal : undefined };
}

/** The pin NEXT names on this floor, where the Map is to mark it (the switch is on). */
function nextGoalPin(
    p: Pick<MapPanelProps, 'mapOptions' | 'nextPinId'>,
    layer: MapLayer,
): MapLandmark | undefined {
    if (p.mapOptions.showNextMark === false || !p.nextPinId) return undefined;
    return layer.landmarks.find(lm => lm.id === p.nextPinId);
}

/**
 * What the map draws on this floor: the pins that pass the player's filters, their own notes,
 * live actors, and the AI route's highlight and waypoints.
 */
export function useVisiblePins(
    p: Pick<
        MapPanelProps,
        | 'gameId'
        | 'gameState'
        | 'manualDoneForGame'
        | 'pinRules'
        | 'pinCategories'
        | 'mapOptions'
        | 'mapConfig'
        | 'activeObjectiveIds'
        | 'difficultyUnknown'
        | 'customPinsForLocation'
        | 'spotlight'
        | 'activeTrail'
        | 'locationId'
        | 'nextPinId'
    >,
    activeLayer: MapLayer,
    v: Pick<ReturnType<typeof useMapView>, 'view3d' | 'roomPolygons' | 'isTiltedOrRotated'>,
) {
    const { gameState, manualDoneForGame, pinRules, mapOptions } = p;
    const trail = p.activeTrail?.trail ?? null;
    const spotTarget = p.spotlight?.target ?? null;
    const isSpotlighted = (lm: MapLandmark) =>
        isSpotlit(lm, activeLayer.id, {
            target: spotTarget,
            trail,
            isHidden: pin => isLandmarkHidden(pin, gameState, pinRules),
        });
    const actors = useLiveActors(gameState, mapOptions, activeLayer, p.mapConfig.layers);
    /* a shared floor takes no partner, and is not one of the place's own floors (MAP-509) */
    const ownCount = ownFloors(p.mapConfig.layers).length;
    const partners = useMemo(
        () =>
            isSharedFloor(activeLayer)
                ? []
                : partnersOnMap(gameState?.partners, p.locationId, activeLayer, ownCount),
        [gameState?.partners, p.locationId, activeLayer, ownCount],
    );
    const { categoryShown, cellView } = usePinFilters(p, activeLayer);
    const { scope } = useSpoilers();
    /* Opened chests and marked pins stay, greyed out, unless the player hides completed ones. */
    const ctx: PinVisibilityContext = {
        gameState,
        manualDoneForGame,
        pinRules,
        mapOptions,
        liveNpcCoveredRooms: actors.npcCoveredRooms,
        liveCoveredRooms: actors.enemyCoveredRooms,
        activeObjectiveIds: p.activeObjectiveIds,
        difficultyUnknown: p.difficultyUnknown,
        isSpotlighted,
        categoryShown,
        pinCategories: p.pinCategories,
    };
    const { goal, carrier, kept } = nextStandIn(p, activeLayer, ctx, { ...actors, view: v.view3d });
    const standIns = goalStandIns({
        landmarks: activeLayer.landmarks.filter(lm => lm !== goal),
        nextGoal: scope.nextGoal,
        leftOutForLive: lm => hiddenByLiveActors(lm, ctx),
        ...actors,
        taken: carrier,
    });
    const passed = activeLayer.landmarks.filter(
        lm => lm === kept || standIns.kept.has(lm) || isPinVisible(lm, ctx),
    );
    /* A pin in a cell the level leaves out is held back by `usePinsAsSeen` (MAP-99), the one
     * place that also keeps it from links and the chat; `isPinVisible` doesn't ask twice. */
    const seen = usePinsAsSeen(passed, p, isSpotlighted, cellView);
    /* Recomputed every render: whether a note shows depends on the spotlight and route too. */
    const notes = visibleNotes(p, activeLayer, isSpotlighted);
    /* A nudge highlights only a local target, never a room that is most of the map. */
    const { view3d, roomPolygons, isTiltedOrRotated: tilted } = v;
    const nudgeHighlight = useMemo(
        () => nudgeHighlightFor(trail, view3d, roomPolygons, tilted),
        [trail, view3d, roomPolygons, tilted],
    );
    const waypoints = useMemo(() => routeWaypointsFor(trail, view3d), [trail, view3d]);
    /* the held-back rule is the pin's: a pin the level draws "?" or leaves out marks no one */
    const nextActorId = goal && carrier && seen.viewOf(goal) === 'shown' ? carrier.id : undefined;
    const goalActorIds = standIns.carried
        .filter(({ pin }) => seen.viewOf(pin) === 'shown')
        .map(({ actor }) => actor.id);
    return {
        ...seen,
        /** the live actors that carry the Next mark in a left-out pin's place (MAP-399, MAP-597) */
        nextActorIds: new Set(
            nextActorId === undefined ? goalActorIds : [nextActorId, ...goalActorIds],
        ),
        /** the pin that carries it: none while a live actor does */
        nextPinId: goal && nextActorId === undefined ? goal.id : undefined,
        /* the pin a nudge points at, as its card may say it (MAP-103) */
        destination: () => {
            const lm = destinationLandmark(trail, activeLayer);
            return lm ? seen.asShown(lm) : null;
        },
        notes,
        actors,
        partners,
        isSpotlighted,
        categoryShown,
        nudgeHighlight,
        waypoints,
    };
}
