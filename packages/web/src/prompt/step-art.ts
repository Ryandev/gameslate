import {
    cellViewFor,
    layerViewBox,
    resolveLayerSvgUrl,
    type GameState,
    type MapLandmark,
    type MapLayer,
    type RowPin,
    worldToMapPoint,
    type WalkthroughStep,
} from '@mabelguide/sdk';
import type { LocationMap } from '../chat/nudge.js';
import { findPinOnMap } from '../chat/nudge.js';
import { projectOnCameraFloor } from '../map/camera-view.js';
import { makeActorPictureSrc, type ActorNotes } from '../notes/actorNotes.js';
import type { ImageExt } from '../widgets/common.js';
import { REGISTRY_URL } from '../settings/appConfig.js';
import type { PlaceCells, PlacePicture, StepArt } from '../widgets/step-art.js';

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
}

const mapUrl = (deps: StepArtDeps, layerId: string): string | null =>
    deps.gameId && deps.localMaps?.has(layerId)
        ? `/local-assets/${deps.gameId}/maps/${layerId}.${deps.imageExt}${deps.rev ? `?r=${deps.rev}` : ''}`
        : null;

/* a floor that names no cells, or names one the strictest level ("Only what I've found") draws
 * now, is drawn at every level: there the Map has something to show (SPOILERS-85, #1170) */
function surelyDrawsSomething(layer: MapLayer, state: GameState | null): boolean {
    const names = [layer.exploredWhen, layer.secretWhen, layer.drawnWhen];
    if (names.every(n => n === undefined)) return true;
    const view = cellViewFor(layer, state, 'found');
    return names.some(n => n !== undefined && Object.keys(n).some(cell => view(cell) === 'shown'));
}

/**
 * The floor of a step with no pin: the first built one the Map draws something on. With none
 * sure, the first built one stays, and the cut (`useCutArt`) leaves the picture out if the
 * drawing has nothing shown (a cell the layer doesn't name is drawn, which only the drawing tells).
 */
function placeFloorOf(deps: StepArtDeps, map: LocationMap): MapLayer | undefined {
    const built = map.layers.filter(l => mapUrl(deps, l.id) !== null);
    return built.find(l => surelyDrawsSomething(l, deps.state ?? null)) ?? built[0];
}

/**
 * The place: the Render picture of the pin's floor with the pin's spot in it; a step with no pin
 * (or whose pin isn't on the map) gets the whole place's first built floor, no spot (MISSIONS-42).
 */
function placeOf(
    deps: StepArtDeps,
    map: LocationMap,
    pinId: string | undefined,
): PlacePicture | null {
    const found = pinId === undefined ? null : findPinOnMap(map, lm => lm.id === pinId);
    const layer = found ? map.layers.find(l => l.id === found.layerId) : placeFloorOf(deps, map);
    const url = layer ? mapUrl(deps, layer.id) : null;
    if (!layer || !url) return null;
    const cells = cellsOf(deps, map, layer, found?.lm.cell);
    if (!found) return { url, at: null, ...cells };
    const [x, y, z] = found.lm.world;
    const [vbW, vbH] = layerViewBox(map, layer);
    const world = { x, y, z, headingDeg: 0 };
    /* MAP-549: a camera floor keeps a place past the edge inside its own picture, as the Map does,
     * and a place behind the camera has no spot in it */
    const p = layer.camera
        ? projectOnCameraFloor(layer, { vbW, vbH }, world)
        : worldToMapPoint(layer, world);
    if (p.behindCamera) return { url, at: null, ...cells };
    return { url, at: { fu: p.u / vbW, fv: p.v / vbH }, ...cells };
}

/* SPOILERS-85: a floor that names cells says where its drawing is, for the Map's own cut */
function cellsOf(
    deps: StepArtDeps,
    map: LocationMap,
    layer: MapLayer,
    pinCell: string | undefined,
): { cells: PlaceCells } | null {
    const names = [layer.exploredWhen, layer.secretWhen, layer.drawnWhen];
    if (names.every(n => n === undefined)) return null;
    const svg = resolveLayerSvgUrl(REGISTRY_URL, layer.svg);
    const local = deps.gameId !== null && svg.startsWith(`/local-assets/${deps.gameId}/`);
    return {
        cells: {
            layer,
            planUrl: local && deps.rev ? `${svg}?r=${deps.rev}` : svg,
            viewBox: layerViewBox(map, layer),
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
            /* an actor with no notes entry is still a picture: its id is the picture's (a person
             * the notes file doesn't list) */
            if ('actor' in s) return actorSrc(deps.actorNotes?.[s.actor]?.picture ?? s.actor);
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
    const found = map && findPinOnMap(map, lm => lm.id === pin.pinId);
    const layer = found && map.layers.find(l => l.id === found.layerId);
    if (!layer || keptBack(found.lm, layer)) return null;
    return placeOf(deps, map, pin.pinId);
}

/** The step's art, or null when it has none to draw. */
export function stepArtFor(
    deps: StepArtDeps,
    step: WalkthroughStep,
    locationId: string | undefined,
): StepArt | null {
    const map = deps.mapOf(locationId);
    const place = map ? placeOf(deps, map, step.pinId) : null;
    const subjects = subjectsOf(deps, step.shows);
    return place || subjects.length > 0 ? { place, subjects } : null;
}
