import {
    findMapPointToWorld,
    guardNotNull,
    worldToMapPoint,
    type CustomMapPin,
    type MapLayer,
    type Position3D,
} from '@mabelguide/sdk';
import { noteLayer } from '../map/map-focus.js';
import { findUnprojectMap3DToWorld, type MapView3D } from '../map/map-projection.js';
import { playerWorldOn } from '../map/room-units.js';

/*
 * A personal map note being written: where a new one goes (a tapped point, the player, or the
 * map centre), and the pin it saves as.
 */

export interface NoteDraft {
    id: string;
    layerId: string;
    u: number;
    v: number;
    world: [number, number, number];
    label: string;
    note: string;
    createdAt: number;
    isEdit: boolean;
}

/* Notes keep this far (viewBox units) inside the map edge so the marker stays tappable. */
const NOTE_EDGE_INSET = 8;
/* The player counts as on the map this far inside its edge; otherwise the note goes mid-screen. */
const PLAYER_EDGE_INSET = 4;

const tenth = (n: number) => Math.round(n * 10) / 10;

/**
 * A new note at a viewBox point (clamped inside the map edge). Its world position is `exactWorld`
 * when known, else unprojected from the point, at the player's height (0 without a player).
 */
export function findNoteDraft(opts: {
    view: MapView3D;
    tilted: boolean;
    u: number;
    v: number;
    playerY: number | undefined;
    exactWorld?: [number, number, number];
    now: number;
    random: () => number;
}): NoteDraft | undefined {
    const { view, now } = opts;
    const { layer } = view;
    const u = Math.max(NOTE_EDGE_INSET, Math.min(view.vbW - NOTE_EDGE_INSET, tenth(opts.u)));
    const v = Math.max(NOTE_EDGE_INSET, Math.min(view.vbH - NOTE_EDGE_INSET, tenth(opts.v)));
    const fallbackY = opts.playerY ?? 0;
    const world =
        opts.exactWorld ??
        (opts.tilted
            ? findUnprojectMap3DToWorld(view, u, v, fallbackY)
            : findMapPointToWorld(layer, u, v, fallbackY));
    /* MAP-546: a tap the line through which misses the plane in front of the camera drops nothing */
    if (!world) return undefined;
    const flat = worldToMapPoint(layer, { x: world[0], y: world[1], z: world[2], headingDeg: 0 });
    if (flat.behindCamera) return undefined;
    return {
        id: `note_${now.toString(36)}_${opts.random().toString(36).slice(2, 6)}`,
        layerId: layer.id,
        u: tenth(flat.u),
        v: tenth(flat.v),
        world,
        label: '',
        note: '',
        createdAt: now,
        isEdit: false,
    };
}

/** Where "add note" puts a note: on the player when they're on this map, else null. */
export function playerNotePoint(
    view: { layer: MapView3D['layer']; vbW: number; vbH: number },
    pos: Position3D | null,
    playerLayer: MapLayer = view.layer,
): { u: number; v: number; world: [number, number, number] } | null {
    /* MAP-626: a spot in a room's units means nothing on another floor: not offered there */
    const otherFloor = view.layer.id !== playerLayer.id;
    if (otherFloor && (view.layer.roomShift || playerLayer.roomShift)) return null;
    /* MAP-624: a note keeps a world point: the player's, where a floor shifts its rooms */
    const at = playerWorldOn(view.layer, pos);
    if (!at) return null;
    const p = worldToMapPoint(view.layer, at);
    const inset = PLAYER_EDGE_INSET;
    if (p.behindCamera) return null;
    if (p.u < inset || p.u > view.vbW - inset || p.v < inset || p.v > view.vbH - inset) return null;
    return { u: p.u, v: p.v, world: [tenth(at.x), tenth(at.y), tenth(at.z)] };
}

/** `findNoteDraft` for a floor that always has a place for the point (one without a camera). */
export function newNoteDraft(opts: Parameters<typeof findNoteDraft>[0]): NoteDraft {
    const draft = findNoteDraft(opts);
    guardNotNull(draft, 'a floor with a camera may drop no note: ask findNoteDraft');
    return draft;
}

/** The pin a draft saves as; null while it has no title. */
export function noteDraftToPin(draft: NoteDraft, locationId: string): CustomMapPin | null {
    const label = draft.label.trim();
    if (!label) return null;
    const note = draft.note.trim();
    return {
        id: draft.id,
        locationId,
        layerId: draft.layerId,
        u: draft.u,
        v: draft.v,
        world: draft.world,
        label,
        ...(note ? { note } : {}),
        createdAt: draft.createdAt,
    };
}

/**
 * The draft, when its note is on this floor (`noteLayer`: a note whose floor is gone is on the one
 * its place falls on); saving still keeps the floor id it has (MAP-253).
 */
export function draftOnFloor(
    draft: NoteDraft | null,
    layers: readonly MapLayer[],
    layerId: string,
): NoteDraft | null {
    return draft && noteLayer(draft, layers).id === layerId ? draft : null;
}

/** A note's card text: its own words, and a reminder of how to bring it back once marked done. */
export function notePinCardText(pin: CustomMapPin, markedDone: boolean): string {
    if (markedDone) {
        return `${pin.note ? `${pin.note}\n\n` : ''}Marked as done — tap "Mark uncollected" if you still need this reminder.`;
    }
    return (
        pin.note ||
        'Personal field note — mark route to navigate back here, edit, or mark as done once resolved.'
    );
}

/** A client position as a viewBox point over the map viewport's on-screen rect. */
export function clientToViewBox(
    rect: { left: number; top: number; width: number; height: number },
    clientX: number,
    clientY: number,
    [vbW, vbH]: readonly [number, number],
): { u: number; v: number } {
    return {
        u: ((clientX - rect.left) / rect.width) * vbW,
        v: ((clientY - rect.top) / rect.height) * vbH,
    };
}
