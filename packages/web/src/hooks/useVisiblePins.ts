import { useMemo, useState } from 'react';
import { cellViewFor, type CellView, type MapLandmark, type MapLayer } from '@gameslate/sdk';
import { getLandmarkDoneState } from '../ai/llm.js';
import { destinationLandmark, isSpotlit, noteLayer } from '../map/map-focus.js';
import { nudgeHighlightFor, routeWaypointsFor } from '../map/MapLayers.js';
import type { MapPanelProps } from '../map/map-types.js';
import { noteLandmark } from '../map/MapPins.js';
import { categoryShownFor, isPinVisible } from '../map/pinVisibility.js';
import { useLiveActors } from './useLiveActors.js';
import { partnersOnMap } from '../partners.js';
import {
    pinAsNamed,
    pinAsShown,
    pinContextShown,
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
    const viewed = passed.map(lm => ({
        lm,
        view: isSpotlighted(lm) ? 'shown' : pinSpoilerView(lm, p.locationId, sc),
    }));
    const ids = new Set(viewed.filter(v => v.view === 'masked').map(v => v.lm.id));
    const landmarks = viewed.flatMap(({ lm, view }) =>
        view === 'withheld'
            ? []
            : [view === 'masked' ? unseenPin(lm) : pinAsShown(lm, p.locationId, sc)],
    );
    return {
        landmarks,
        unseen: { ids, open: open !== null && ids.has(open) ? open : null, setOpen },
        /** a pin of this floor as a link may name it, or undefined while it's kept back */
        named: (lm: MapLandmark) => pinAsNamed(lm, p.locationId, sc, isSpotlighted(lm)),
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
        | 'locationId'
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
        const done = getLandmarkDoneState(synth, gameState, manualDoneForGame, {
            rules: pinRules,
            place: p.locationId,
        });
        return !(done.done && mapOptions.hideCompleted);
    });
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
    >,
    activeLayer: MapLayer,
    v: Pick<ReturnType<typeof useMapView>, 'view3d' | 'roomPolygons' | 'isTiltedOrRotated'>,
) {
    const { gameState, manualDoneForGame, pinRules, mapOptions } = p;
    const trail = p.activeTrail?.trail ?? null;
    const spotTarget = p.spotlight?.target ?? null;
    const isSpotlighted = (lm: MapLandmark) => isSpotlit(lm, spotTarget, trail);
    const actors = useLiveActors(gameState, mapOptions, activeLayer, p.mapConfig.layers);
    const partners = useMemo(
        () =>
            partnersOnMap(
                gameState?.partners,
                p.locationId,
                activeLayer,
                p.mapConfig.layers.length,
            ),
        [gameState?.partners, p.locationId, activeLayer, p.mapConfig.layers.length],
    );
    const { categoryShown, cellView } = usePinFilters(p, activeLayer);
    /* Opened chests and marked pins stay, greyed out, unless the player hides completed ones. */
    const passed = activeLayer.landmarks.filter(lm =>
        isPinVisible(lm, {
            gameState,
            locationId: p.locationId,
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
        }),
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
    return {
        ...seen,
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
