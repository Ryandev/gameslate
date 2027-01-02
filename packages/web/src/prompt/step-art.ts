import {
    layerViewBox,
    shownActorPicture,
    type GameState,
    type MapLandmark,
    type MapLayer,
    type RowPin,
    worldToMapPoint,
    type WalkthroughStep,
} from '@mabelguide/sdk';
import type { LocationMap } from '../chat/nudge.js';
import { findDrawnPin, type DrawnPinContext, type FloorPin } from './drawn-pin.js';
import { projectOnCameraFloor } from '../map/camera-view.js';
import { makeActorPictureSrc, type ActorNotes } from '../notes/actorNotes.js';
import type { ImageExt } from '../widgets/common.js';
import { floorDrawingUrl } from '../session/floorDrawingUrl.js';
import { REGISTRY_URL } from '../settings/appConfig.js';
import { floorWithheld } from '../spoilers/floorSpoilers.js';
import type { PlaceCells, PlaceOutline, PlacePicture, StepArt } from '../widgets/step-art.js';

/* MISSIONS-42 to 44: what a step's picture is made of, from the player's own built assets. */

export interface StepArtDeps {
    gameId: string | null;
    imageExt: ImageExt;
    /** the build's revision, so a rebuilt picture isn't the phone's cached one */
    rev: string | undefined;
    localMaps: ReadonlySet<string> | undefined;
    localActors: Set<string> | undefined;
    actorNotes: ActorNotes | null | undefined;
    iconFor: (itemId: string) => string | null;
    iconSrc: (icon: string) => string | null;
    /** the map of a place, the player's own or another's; none when not known */
    mapOf: (locationId: string | undefined) => LocationMap | undefined;
    /** what the Map draws now with that place in view: which floors (MISSIONS-73), which pins
     * (ITEMS-105), which cells (SPOILERS-85) */
    drawnIn: (placeId: string | undefined) => DrawnPinContext;
}

const mapUrl = (deps: StepArtDeps, layerId: string): string | null =>
    deps.gameId && deps.localMaps?.has(layerId)
        ? `/local-assets/${deps.gameId}/maps/${layerId}.${deps.imageExt}${deps.rev ? `?r=${deps.rev}` : ''}`
        : null;

/**
 * The place: the Render picture of the pin's floor with the pin's spot in it; a step with no pin
 * (or whose pin isn't on the map) gets the first built floor of the place that the Map draws at
 * the player's level, no spot (MISSIONS-42, MISSIONS-73).
 */
function placeOf(
    deps: StepArtDeps,
    map: LocationMap,
    { found, placeId }: { found: FloorPin | undefined; placeId: string | undefined },
): PlacePicture | null {
    const { scope, state, ctx } = deps.drawnIn(placeId);
    const layer = found
        ? found.layer
        : map.layers.find(
              l => mapUrl(deps, l.id) !== null && !floorWithheld(l, scope.level, state, ctx),
          );
    const url = layer ? mapUrl(deps, layer.id) : null;
    if (!layer || !url) return null;
    const outline = { planUrl: planUrlOf(deps, layer), viewBox: layerViewBox(map, layer) };
    const drawn = { url, outline, ...cellsOf(state, layer, outline, found?.lm.cell) };
    if (!found) return { ...drawn, at: null };
    const [x, y, z] = found.lm.world;
    const [vbW, vbH] = outline.viewBox;
    const world = { x, y, z, headingDeg: 0 };
    /* MAP-549: a camera floor keeps a place past the edge inside its own picture, as the Map does,
     * and a place behind the camera has no spot in it */
    const p = layer.camera
        ? projectOnCameraFloor(layer, { vbW, vbH }, world)
        : worldToMapPoint(layer, world);
    if (p.behindCamera) return { ...drawn, at: null };
    return { ...drawn, at: { fu: p.u / vbW, fv: p.v / vbH } };
}

/* the floor's drawing, the build's own one asked for by its revision */
function planUrlOf(deps: StepArtDeps, layer: MapLayer): string {
    const svg = floorDrawingUrl(REGISTRY_URL, layer.svg);
    const local = deps.gameId !== null && svg.startsWith(`/local-assets/${deps.gameId}/`);
    return local && deps.rev ? `${svg}?r=${deps.rev}` : svg;
}

/* SPOILERS-85: a floor that names cells says where its drawing is, for the Map's own cut */
function cellsOf(
    state: GameState | null,
    layer: MapLayer,
    outline: PlaceOutline,
    pinCell: string | undefined,
): { cells: PlaceCells } | null {
    const names = [layer.exploredWhen, layer.secretWhen, layer.drawnWhen];
    if (names.every(n => n === undefined)) return null;
    return {
        cells: {
            layer,
            ...outline,
            state,
            ...(pinCell === undefined ? {} : { pinCell }),
        },
    };
}

/** What a `shows` list may hold, on a step or a timeline entry (MISSIONS-43, MISSIONS-51). */
export type Shows = NonNullable<WalkthroughStep['shows']>;

/** MISSIONS-44: the `shows` pictures in order, a built one only; with none given, nobody. */
export function subjectsOf(deps: StepArtDeps, shows: Shows | undefined): string[] {
    const actorSrc = makeActorPictureSrc(deps.gameId, deps.localActors, deps.imageExt, deps.rev);
    return (shows ?? [])
        .map(s => {
            if ('actor' in s) return actorSrc(shownActorPicture(s, deps.actorNotes));
            return 'item' in s ? deps.iconFor(s.item) : deps.iconSrc(s.icon);
        })
        .filter((src): src is string => src !== null);
}

/**
 * MISSIONS-59, 62: the piece of map around a row's pin; none when the built map lacks the pin (its
 * whole floor would say nothing of where), its pack hides it, or `keptBack` says the Map wouldn't show it so.
 */
export function pinPlaceOf(
    deps: StepArtDeps,
    pin: RowPin,
    keptBack: (lm: MapLandmark, layer: MapLayer) => boolean,
): PlacePicture | null {
    const map = deps.mapOf(pin.locationId);
    const at = { pinId: pin.pinId, placeId: pin.locationId };
    const found = map && findDrawnPin(map, at, deps.drawnIn(at.placeId));
    if (!found || found.hidden || keptBack(found.lm, found.layer)) return null;
    return placeOf(deps, map, { found, placeId: at.placeId });
}

/** The step's art, or null when it has none to draw. */
export function stepArtFor(
    deps: StepArtDeps,
    step: WalkthroughStep,
    locationId: string | undefined,
): StepArt | null {
    const map = deps.mapOf(locationId);
    const found =
        map && step.pinId !== undefined
            ? findDrawnPin(
                  map,
                  { pinId: step.pinId, placeId: locationId ?? '' },
                  deps.drawnIn(locationId),
              )
            : undefined;
    const place = map ? placeOf(deps, map, { found, placeId: locationId }) : null;
    const subjects = subjectsOf(deps, step.shows);
    return place || subjects.length > 0 ? { place, subjects } : null;
}
