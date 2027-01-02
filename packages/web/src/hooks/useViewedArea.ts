import { withSharedFloors } from '../session/sharedLayers.js';
import { useEffect, useMemo } from 'react';
import type {
    GameManifest,
    GameState,
    LocationMapConfig,
    MapLandmark,
    SpotlightTarget,
} from '@mabelguide/sdk';
import { getActiveObjectivesForDifficulty } from '@mabelguide/sdk';
import { floorButtonLabels } from '../map/floor-names.js';
import type { MapPanelProps } from '../map/map-types.js';
import type { PlaceShown } from '../map/nextMark.js';
import type { AppModel } from './useAppModel.js';
import type { CameFrom } from '../map/exitTap.js';
import type { PanelId } from '../settings/appConfig.js';

/* ITEMS-76, MAP-310: the Map opened on an area the player isn't in, held until the player taps
 * Follow or the way back. */

/** The area asked for, and in which game: a new game forgets it. */
export interface ViewedArea {
    gameId: string | null;
    locationId: string;
    /** whether the Map was following the player when it was left (MAP-311) */
    wasFollowing: boolean;
    /** the floor that holds the pin, which the map opens on */
    layerId?: string;
    /** opened by tapping an exit: the place left, whose exit back lights (MAP-519) */
    cameFrom?: CameFrom;
    /** the place this visit began on, once exits led on from it: the way there stays open (MAP-660) */
    askedFor?: string;
}

export interface ViewedAreaDeps {
    gameId: string | null;
    gameState: GameState | null;
    manifest: GameManifest | null;
    /** the player's own area, by name */
    hereName: string;
    viewedArea: ViewedArea | null;
    setViewedArea: (area: ViewedArea | null) => void;
    showSpotlight: (target: SpotlightTarget | null) => void;
    /** told, on the way back, whether to follow the player again */
    resumeFollow: { current: boolean };
    /** told, on the way back, which of the player's own floors to show */
    resumeLayer: { current: string | null };
    /** the player's own place's map: its floors are the tabs beside the area's */
    homeMap: LocationMapConfig | undefined;
}

const NO_PLAYER = { current: null };
const NO_TRAIL: { current: never[] } = { current: [] };

/** The Map's props for the asked-for area (over the player's own), or null when it shows the player's. */
export function useViewedArea(d: ViewedAreaDeps): Partial<MapPanelProps> | null {
    const { gameId, gameState, manifest, viewedArea, setViewedArea, showSpotlight } = d;
    const { resumeFollow, resumeLayer, homeMap } = d;
    const wasFollowing = viewedArea?.wasFollowing ?? false;
    const layerId = viewedArea?.layerId;
    const cameFrom = viewedArea?.cameFrom;
    const id = viewedArea?.gameId === gameId ? viewedArea?.locationId : undefined;
    const area = id !== undefined && id !== gameState?.locationId ? manifest?.locations[id] : null;
    const difficulty = gameState?.difficulty;
    const objectives = useMemo(
        () =>
            manifest && id !== undefined && area
                ? getActiveObjectivesForDifficulty(manifest, id, difficulty)
                : [],
        [manifest, id, area, difficulty],
    );
    /* the player walked into the place shown: it is theirs now, and the visit is over */
    const entered = id !== undefined && id === gameState?.locationId;
    useEffect(() => {
        if (!entered) return;
        resumeFollow.current = wasFollowing;
        setViewedArea(null);
        showSpotlight(null);
    }, [entered, wasFollowing, resumeFollow, setViewedArea, showSpotlight]);
    return useMemo(() => {
        /* the player's own floors, or with a single floor the place itself: a tab back to it */
        const floors = homeMap?.layers ?? [];
        const labels = floorButtonLabels(floors, d.hereName);
        const tabs =
            floors.length > 1
                ? floors.map((f, i) => ({ id: f.id, label: labels[i] ?? f.name }))
                : [{ id: '', label: d.hereName }];
        const leave = (floorId: string, follow = wasFollowing) => {
            resumeFollow.current = follow;
            resumeLayer.current = floorId || null;
            setViewedArea(null);
            showSpotlight(null);
        };
        if (id === undefined || !area?.map) return null;
        return {
            locationId: id,
            mapConfig: area.map,
            place: { title: area.name, viewed: { tabs, onPick: leave } },
            /* nothing of the player's own place: not their marker, trail, route or what's around them */
            gameState: gameState && {
                ...gameState,
                locationId: id,
                position: null,
                enemies: [],
                npcs: [],
            },
            roomId: undefined,
            yCoord: undefined,
            positionRef: NO_PLAYER,
            trailRef: NO_TRAIL,
            activeTrail: null,
            nudgeCard: null,
            customPinsForLocation: [],
            activeObjectives: objectives,
            activeObjectiveIds: new Set(objectives.map(o => o.id)),
            viewing: {
                hereName: d.hereName,
                onFollow: () => leave('', true),
                layerId,
                cameFrom,
            },
        };
    }, [
        id,
        area,
        gameState,
        objectives,
        d.hereName,
        setViewedArea,
        showSpotlight,
        resumeFollow,
        resumeLayer,
        homeMap,
        wasFollowing,
        layerId,
        cameFrom,
    ]);
}

/** The place the Map shows in this game where it isn't the player's (`here`), or undefined. */
export const placeShownOf = (
    area: ViewedArea | null,
    { gameId, here }: { gameId: string | null; here: string | undefined },
): PlaceShown | undefined =>
    area && area.gameId === gameId && area.locationId !== here ? area : undefined;

/** MAP-310: the area's tab is left with the Map: on another panel, the Map comes back on the
 * player's own place, Follow as it was. */
export function useLeaveViewedArea(
    onMap: boolean,
    d: Pick<ViewedAreaDeps, 'viewedArea' | 'setViewedArea' | 'showSpotlight' | 'resumeFollow'>,
) {
    const { viewedArea, setViewedArea, showSpotlight, resumeFollow } = d;
    useEffect(() => {
        if (onMap || !viewedArea) return;
        resumeFollow.current = viewedArea.wasFollowing;
        setViewedArea(null);
        showSpotlight(null);
    }, [onMap, viewedArea, setViewedArea, showSpotlight, resumeFollow]);
}

/** "Show on map" for a pin of another area: asks for the area, highlights the pin there (no route
 * is drawn: the Map shows none while another place is shown, and the player's own route is left
 * alone, since clearing it goes through the daemon, whose echo of the clear wipes the pin's
 * highlight), and brings the Map up. */
export function showAreaPin(
    d: Pick<ViewedAreaDeps, 'gameId' | 'setViewedArea' | 'showSpotlight'> & {
        setActivePanel: (panel: PanelId) => void;
        /** whether the Map is following the player now */
        followNow: { current: boolean };
    },
    locationId: string,
    lm: MapLandmark,
    layerId: string,
): void {
    d.setViewedArea({
        gameId: d.gameId,
        locationId,
        wasFollowing: d.followNow.current,
        layerId,
    });
    /* no label: the Map names the pin as its level does, "?" while it holds it back (SPOILERS-76) */
    d.showSpotlight({ landmarkId: lm.id });
    d.setActivePanel('map');
}

/** "Open map" on a pin that opens a place (MAP-499): shows that place as a visited place, on the
 * floor the Map opens it on, with no pin lit and no route. */
export function openPlaceMap(
    d: Pick<ViewedAreaDeps, 'gameId' | 'setViewedArea' | 'showSpotlight'> & {
        followNow: { current: boolean };
        /** while a place is already shown, the follow it was opened with: the way back is the same */
        wasFollowing?: boolean;
        /** the place the visit began on, where an exit of it, or beyond it, was tapped (MAP-660) */
        askedFor?: string | undefined;
    },
    locationId: string,
    /** opened by tapping an exit: the place left, and the floor that leads back to it (MAP-574) */
    by?: { cameFrom: CameFrom; layerId?: string | undefined },
): void {
    d.setViewedArea({
        gameId: d.gameId,
        locationId,
        wasFollowing: d.wasFollowing ?? d.followNow.current,
        ...(by?.layerId === undefined ? {} : { layerId: by.layerId }),
        ...(by ? { cameFrom: by.cameFrom } : {}),
        ...(d.askedFor === undefined ? {} : { askedFor: d.askedFor }),
    });
    d.showSpotlight(null);
}

/** The app model's pieces `useViewedArea` reads. */
export function useViewedAreaOf(
    m: Pick<AppModel, 'gameId' | 'gameState' | 'manifest' | 'locMap'> &
        ShownPlaceModel & { loc: Pick<AppModel['loc'], 'placeTitle'> },
) {
    return useViewedArea({
        gameId: m.gameId,
        gameState: m.gameState,
        manifest: m.manifest,
        hereName: m.loc.placeTitle,
        viewedArea: m.shell.viewedArea,
        setViewedArea: m.shell.setViewedArea,
        showSpotlight: m.live.showSpotlight,
        resumeFollow: m.shell.followMemo.resume,
        resumeLayer: m.shell.followMemo.layer,
        /* the Whole map's tab is there from a visited place too (MAP-310) */
        homeMap: m.locMap && withSharedFloors(m.manifest, m.gameState?.locationId ?? '', m.locMap),
    });
}

/** What of the app's model holds the place the Map shows, and shows another. */
export interface ShownPlaceModel {
    shell: Pick<AppModel['shell'], 'viewedArea' | 'setViewedArea' | 'followMemo'>;
    live: Pick<AppModel['live'], 'showSpotlight'>;
}

/** `useLeaveViewedArea` over the app model. */
export function useLeaveViewedAreaOf(onMap: boolean, m: Pick<AppModel, 'shell' | 'live'>) {
    useLeaveViewedArea(onMap, {
        viewedArea: m.shell.viewedArea,
        setViewedArea: m.shell.setViewedArea,
        showSpotlight: m.live.showSpotlight,
        resumeFollow: m.shell.followMemo.resume,
    });
}
