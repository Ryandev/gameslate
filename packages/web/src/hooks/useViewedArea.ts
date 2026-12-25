import { useMemo } from 'react';
import type {
    GameManifest,
    GameState,
    MapLandmark,
    MapTrail,
    SpotlightTarget,
} from '@gameslate/sdk';
import { getActiveObjectivesForDifficulty } from '@gameslate/sdk';
import type { MapPanelProps } from '../map/map-types.js';
import type { AppModel } from './useAppModel.js';
import type { PanelId } from '../settings/appConfig.js';

/* ITEMS-76, MAP-310: the Map opened on an area the player isn't in, held until the player taps
 * Follow or the way back. */

/** The area asked for, and in which game: a new game forgets it. */
export interface ViewedArea {
    gameId: string | null;
    locationId: string;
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
}

const NO_PLAYER = { current: null };
const NO_TRAIL: { current: never[] } = { current: [] };

/** The Map's props for the asked-for area (over the player's own), or null when it shows the player's. */
export function useViewedArea(d: ViewedAreaDeps): Partial<MapPanelProps> | null {
    const { gameId, gameState, manifest, viewedArea, setViewedArea, showSpotlight } = d;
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
    return useMemo(() => {
        if (id === undefined || !area?.map) return null;
        return {
            locationId: id,
            mapConfig: area.map,
            place: { title: area.name },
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
                onBack: () => {
                    setViewedArea(null);
                    showSpotlight(null);
                },
            },
        };
    }, [id, area, gameState, objectives, d.hereName, setViewedArea, showSpotlight]);
}

/** "Show on map" for a pin of another area: asks for the area, highlights the pin there (no route
 * is drawn, and one for the player's own place is cleared), and brings the Map up. */
export function showAreaPin(
    d: Pick<ViewedAreaDeps, 'gameId' | 'setViewedArea' | 'showSpotlight'> & {
        setActivePanel: (panel: PanelId) => void;
        broadcastTrail: (trail: MapTrail | null) => void;
    },
    locationId: string,
    lm: MapLandmark,
): void {
    d.setViewedArea({ gameId: d.gameId, locationId });
    d.broadcastTrail(null);
    d.showSpotlight({ landmarkId: lm.id, label: lm.label });
    d.setActivePanel('map');
}

/** The app model's pieces `useViewedArea` reads. */
export function useViewedAreaOf(
    m: Pick<AppModel, 'gameId' | 'gameState' | 'manifest' | 'loc' | 'shell' | 'live'>,
) {
    return useViewedArea({
        gameId: m.gameId,
        gameState: m.gameState,
        manifest: m.manifest,
        hereName: m.loc.placeTitle,
        viewedArea: m.shell.viewedArea,
        setViewedArea: m.shell.setViewedArea,
        showSpotlight: m.live.showSpotlight,
    });
}
