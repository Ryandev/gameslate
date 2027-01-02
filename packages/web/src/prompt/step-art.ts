import {
    layerViewBox,
    shownActorPicture,
    type EvaluationContext,
    type GameState,
    type MapLandmark,
    type MapLayer,
    type RowPin,
    type SpoilerLevel,
    worldToMapPoint,
    type WalkthroughStep,
} from '@mabelguide/sdk';
import type { LocationMap } from '../chat/nudge.js';
import { findPinOnMap } from '../chat/nudge.js';
import { drawnPinOnMap } from './drawn-pin.js';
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
    /** the player's state, for the cells the Map draws (SPOILERS-85) */
    state?: GameState | null;
    /** the spoiler level, and what resolves a `{ mission }` condition: which floors the Map draws
     * (MISSIONS-73) */
    level: SpoilerLevel;
    ctx?: EvaluationContext;
    /** the pack hides a pin now (MAP-381): a step's picture is cut from a pin the Map draws (ITEMS-112) */
    isHidden: (lm: MapLandmark) => boolean;
}

const mapUrl = (deps: StepArtDeps, layerId: string): string | null =>
    deps.gameId && deps.localMaps?.has(layerId)
        ? `/local-assets/${deps.gameId}/maps/${layerId}.${deps.imageExt}${deps.rev ? `?r=${deps.rev}` : ''}`
        : null;

/* ITEMS-110, 112: the pin the Map draws, else the first of that id as before */
function stepPin(deps: StepArtDeps, map: LocationMap, pin: { pinId: string; locationId?: string }) {
    const state = deps.state ?? null;
    const drawn = drawnPinOnMap(map, pin.pinId, {
        isHidden: deps.isHidden,
        level: deps.level,
        state,
        ctx: deps.ctx,
        standsHere: pin.locationId !== undefined && pin.locationId === state?.locationId,
        passOverHidingFloors: true,
    });
    return drawn ?? findPinOnMap(map, lm => lm.id === pin.pinId);
}

/**
 * The place: the Render picture of the pin's floor with the pin's spot in it; a step with no pin
 * (or whose pin isn't on the map) gets the first built floor of the place that the Map draws at
 * the player's level, no spot (MISSIONS-42, MISSIONS-73).
 */
function placeOf(
    deps: StepArtDeps,
    map: LocationMap,
    pin: { pinId: string | undefined; locationId: string | undefined },
): PlacePicture | null {
    const { pinId, locationId } = pin;
    const found = pinId === undefined ? null : stepPin(deps, map, { pinId, locationId });
    const layer = found
        ? map.layers.find(l => l.id === found.layerId)
        : map.layers.find(
              l =>
                  mapUrl(deps, l.id) !== null &&
                  !floorWithheld(l, deps.level, deps.state ?? null, deps.ctx),
          );
    const url = layer ? mapUrl(deps, layer.id) : null;
    if (!layer || !url) return null;
    const outline = { planUrl: planUrlOf(deps, layer), viewBox: layerViewBox(map, layer) };
    const drawn = { url, outline, ...cellsOf(deps, layer, outline, found?.lm.cell) };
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
    deps: StepArtDeps,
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
            state: deps.state ?? null,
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
 * whole floor would say nothing of where) or `keptBack` says the Map wouldn't show it so.
 */
export function pinPlaceOf(
    deps: StepArtDeps,
    pin: RowPin,
    keptBack: (lm: MapLandmark, layer: MapLayer) => boolean,
): PlacePicture | null {
    const map = deps.mapOf(pin.locationId);
    const found = map && stepPin(deps, map, pin);
    const layer = found && map.layers.find(l => l.id === found.layerId);
    /* ITEMS-113: kept back is judged on the pin the picture is cut from */
    if (!layer || keptBack(found.lm, layer)) return null;
    return placeOf(deps, map, pin);
}

/** The step's art, or null when it has none to draw. */
export function stepArtFor(
    deps: StepArtDeps,
    step: WalkthroughStep,
    locationId: string | undefined,
): StepArt | null {
    const map = deps.mapOf(locationId);
    const place = map ? placeOf(deps, map, { pinId: step.pinId, locationId }) : null;
    const subjects = subjectsOf(deps, step.shows);
    return place || subjects.length > 0 ? { place, subjects } : null;
}
