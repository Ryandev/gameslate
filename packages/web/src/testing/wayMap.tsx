import { useMemo, useState } from 'react';
import type {
    GameManifest,
    LocationMapConfig,
    MapLandmark,
    SpoilerLevel,
    SpotlightTarget,
} from '@mabelguide/sdk';
import { guard } from '@mabelguide/sdk';
import { placeShownOf, showAreaPin, useViewedAreaOf } from '../hooks/useViewedArea.js';
import { useSavedViewedArea } from '../hooks/viewedAreaSaved.js';
import { MapPanel } from '../map/MapPanel.js';
import type { MapPanelProps } from '../map/map-types.js';
import { nextNamingOfModel, withNextGoal } from '../map/nextMark.js';
import { openPlaceOf } from '../map/openPlace.js';
import { oneLayerMap, packData, pin, state } from './fixtures.js';
import { mapPanelProps } from './mapPanelProps.js';
import { underSpoilers } from './spoilers.js';

/*
 * The Map joined up as the app joins it (the spoiler scope, the place shown, a tap on an exit) over a
 * made-up game: the player stands in Broad Field, Next is at Green Ranch, and Long Road lies between
 * the two. For the unit tests and for tools/ui-check-way-back.mjs (MAP-658 to MAP-660).
 */

type WorldPoint = [number, number, number];

const exit = (id: string, world: WorldPoint, over: Partial<MapLandmark>): MapLandmark =>
    /* an exit names its place twice, as the games' own maps do */
    pin(id, { kind: 'exit', world, area: over.opensPlace, ...over });

/* drawn with north up: x to the right, z down */
function placeMap(landmarks: MapLandmark[]): LocationMapConfig {
    const map = oneLayerMap(landmarks);
    return { ...map, layers: map.layers.map(layer => ({ ...layer, affine: [1, 0, 0, 0, 1, 0] })) };
}

const FIELD = placeMap([
    exit('field_to_road', [20, 0, 80], { label: 'Exit to Long Road', opensPlace: 'road' }),
    exit('field_to_marsh', [50, 0, 95], { label: 'Exit to Low Marsh', opensPlace: 'marsh' }),
]);
const ROAD = placeMap([
    exit('road_to_field', [90, 0, 50], { label: 'Exit to Broad Field', opensPlace: 'field' }),
    exit('road_to_ranch', [10, 0, 50], { label: 'Exit to Green Ranch', opensPlace: 'ranch' }),
    exit('road_to_track', [50, 0, 85], { label: 'Exit to Race Track', opensPlace: 'track' }),
    pin('road_tower', { world: [20, 0, 20], label: 'Tall Tower', area: 'ranch' }),
    pin('road_chest', {
        kind: 'poi',
        world: [50, 0, 20],
        label: 'Silver Saddle',
        collectedBy: { flag: 'saddle' },
        revealWhen: { flag: 'saddle_heard_of' },
    }),
]);
/* the ranch's ways out are at its far side: close up on its pin they are off a phone's screen */
const RANCH = placeMap([
    pin('rider', { kind: 'npc', world: [12, 0, 50], label: 'The Rider' }),
    exit('ranch_to_road', [96, 0, 46], { label: 'Exit to Long Road', opensPlace: 'road' }),
    exit('ranch_to_road_2', [96, 0, 62], { label: 'Exit to Long Road', opensPlace: 'road' }),
]);

export const WAY_MANIFEST: GameManifest = {
    schemaVersion: 1,
    gameId: 'way',
    requiresStateSchema: 2,
    title: 'Way',
    capabilities: ['location'],
    items: {},
    locations: {
        field: { name: 'Broad Field', map: FIELD },
        road: { name: 'Long Road', map: ROAD },
        ranch: { name: 'Green Ranch', map: RANCH },
        marsh: { name: 'Low Marsh', map: oneLayerMap([pin('reeds')]) },
        track: { name: 'Race Track', map: oneLayerMap([pin('flag')]) },
    },
};

const FLAGS = { saddle: false, saddle_heard_of: false };

const stepAt = (locationId: string, pinId: string) => ({
    id: 'step',
    title: 'Find the rider',
    text: 'Go.',
    done: { has: 'song' },
    locationId,
    pinId,
});

export interface WayMapOptions {
    level?: SpoilerLevel;
    manifest?: GameManifest;
    /** Next's step; the rider at the ranch by default */
    next?: { locationId: string; pinId: string };
    /** the Map's "Next mark" option */
    markNext?: boolean;
    visited?: readonly string[];
    map?: Partial<MapPanelProps>;
}

/** The pin "Show on map" is pressed for. */
export interface PinAsked {
    locationId: string;
    pinId: string;
}

/* what of the app's model the Map's own joins read, held as the app holds it */
function useWayModel(options: WayMapOptions) {
    const manifest = options.manifest ?? WAY_MANIFEST;
    const next = options.next ?? { locationId: 'ranch', pinId: 'rider' };
    const [viewedArea, setViewedArea] = useSavedViewedArea();
    const [spotlight, setSpotlight] = useState<MapPanelProps['spotlight']>(null);
    const [followMemo] = useState<NonNullable<MapPanelProps['followMemo']>>(() => ({
        now: { current: false },
        press: { current: null },
        level: { current: null },
        game: { current: null },
        resume: { current: false },
        layer: { current: null },
    }));
    const gameState = useMemo(
        () => state({ locationId: 'field', position: null, flags: FLAGS }),
        [],
    );
    const pack = packData({
        items: [{ id: 'song', label: 'Song' }],
        walkthrough: {
            chapters: [{ id: 'c', title: 'C', steps: [stepAt(next.locationId, next.pinId)] }],
        },
    });
    const showSpotlight = (target: SpotlightTarget | null) =>
        setSpotlight(before => ({ target, seq: (before?.seq ?? 0) + 1 }));
    const scope = withNextGoal(
        {
            level: options.level ?? 'left',
            reveals: [],
            state: gameState,
            manifest,
            visited: new Set(options.visited ?? []),
            here: 'field',
        },
        pack,
        options.markNext ?? true,
        placeShownOf(viewedArea, { gameId: 'way', here: 'field' }),
    );
    const locMeta = manifest.locations.field;
    return {
        gameId: 'way',
        gameState,
        manifest,
        pack: { ...pack, buildsAssets: false },
        spoilers: { scope },
        locMap: locMeta?.map,
        loc: { placeTitle: 'Broad Field' },
        shell: { viewedArea, setViewedArea, followMemo },
        live: { showSpotlight },
        spotlight,
    };
}

/** The Map, with a button "Show on map" that stands for the one in Missions. */
export function WayMap({ asked, options = {} }: { asked: PinAsked; options?: WayMapOptions }) {
    const model = useWayModel(options);
    const { gameState, manifest, spotlight } = model;
    const { scope } = model.spoilers;
    const { setViewedArea, followMemo } = model.shell;
    const { showSpotlight } = model.live;
    const viewed = useViewedAreaOf(model);
    const askForPin = () => {
        const layer = manifest.locations[asked.locationId]?.map?.layers[0];
        const landmark = layer?.landmarks.find(lm => lm.id === asked.pinId);
        guard(layer && landmark, `${asked.pinId} is on no map`);
        showAreaPin(
            {
                gameId: 'way',
                setViewedArea,
                showSpotlight,
                setActivePanel: () => undefined,
                followNow: followMemo.now,
            },
            asked.locationId,
            landmark,
            layer.id,
        );
    };
    return (
        <>
            <button type="button" className="ask-for-pin" onClick={askForPin}>
                Show on map
            </button>
            {underSpoilers(
                <MapPanel
                    {...mapPanelProps({
                        gameId: 'way',
                        locationId: 'field',
                        gameState,
                        mapConfig: manifest.locations.field?.map,
                        place: { title: 'Broad Field' },
                        nextPinId: nextNamingOfModel(model, viewed)?.pinId ?? null,
                        spotlight,
                        followMemo,
                        openPlace: openPlaceOf(model),
                        getSpotHint: lm =>
                            lm ? { title: lm.label, tier1: '', landmark: lm } : null,
                        ...options.map,
                        ...viewed,
                    })}
                />,
                scope,
            )}
        </>
    );
}
