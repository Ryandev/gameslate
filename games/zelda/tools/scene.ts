import { MM_SCENE_KEYS, OOT_SCENE_KEYS } from './data/scene-keys.js';
import type { ZeldaGame } from './icons.js';
import type { O2rArchive } from './o2r.js';

/*
 * A map layer's geometry in the player's archive, as render_layer_task finds it in
 * tools/extract-zelda-local-assets.py: the layers come from the registry manifest (what the web
 * app shows, so renders line up with its maps and pins), the rooms from the scene's folder, and
 * the drawing from the display lists the room files name.
 */

/** One map layer to render: `maps/<id>.webp` and `meshes/<id>.bin`. */
export interface LayerTask {
    id: string;
    sceneKey: string;
    rooms: number[];
    /** the floor's height band; null for a single-layer location (the whole scene) */
    yRange: [number, number] | null;
    wholeScene: boolean;
    affine: [number, number, number, number, number, number];
    viewBox: [number, number];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const nums = (v: unknown, n: number): number[] | null => {
    if (!Array.isArray(v) || v.length !== n) return null;
    const out = v.map(num);
    return out.every(x => x !== null) ? out.map(x => x ?? 0) : null;
};
const field = (o: unknown, k: string): unknown =>
    typeof o === 'object' && o !== null && k in o ? Reflect.get(o, k) : undefined;

const pair = (v: readonly number[]): [number, number] => [v[0] ?? 0, v[1] ?? 0];

/* one layer of one location, or null when the manifest's entry isn't usable */
function layerTask(
    sceneKey: string,
    viewBox: number[],
    layer: unknown,
    single: boolean,
): LayerTask | null {
    const id = field(layer, 'id');
    const affine = nums(field(layer, 'affine'), 6);
    if (typeof id !== 'string' || !affine) return null;
    const listed = field(layer, 'rooms');
    const rooms = Array.isArray(listed) ? listed.filter((r): r is number => num(r) !== null) : [];
    const yRange = single ? null : nums(field(layer, 'yRange'), 2);
    const [a, b, c, d, e, g] = affine;
    return {
        id,
        sceneKey,
        rooms,
        yRange: yRange ? pair(yRange) : null,
        wholeScene: single || rooms.length === 0,
        affine: [a ?? 0, b ?? 0, c ?? 0, d ?? 0, e ?? 0, g ?? 0],
        viewBox: pair(viewBox),
    };
}

/** Every layer the registry shows for a game, in the manifest's order. */
export function layerTasks(manifest: unknown, game: ZeldaGame): LayerTask[] {
    const keys = game === 'oot' ? OOT_SCENE_KEYS : MM_SCENE_KEYS;
    const locations = field(manifest, 'locations');
    if (typeof locations !== 'object' || locations === null) return [];
    const out: LayerTask[] = [];
    for (const [locId, loc] of Object.entries(locations)) {
        const map = field(loc, 'map');
        const sceneKey = keys[locId];
        const viewBox = nums(field(map, 'viewBox'), 2);
        const layers = field(map, 'layers');
        if (!sceneKey || !viewBox || !Array.isArray(layers)) continue;
        for (const layer of layers) {
            const task = layerTask(sceneKey, viewBox, layer, layers.length === 1);
            if (task) out.push(task);
        }
    }
    return out;
}

/** The scene's folder: MM and OoT dungeons with Master Quest variants under `nonmq/`, the rest of
 * OoT under `shared/` (Master Quest itself is never drawn). */
export function sceneDir(base: O2rArchive, sceneKey: string): string | null {
    for (const variant of ['nonmq', 'shared']) {
        const dir = `scenes/${variant}/${sceneKey}/`;
        for (const p of base.paths()) if (p.startsWith(dir)) return dir;
    }
    return null;
}

/* room file stems: MM `Z2_SEA_room_`, OoT `ydan_room_` (the scene key without `_scene`) */
function roomStems(sceneKey: string): string[] {
    const stems = [`${sceneKey}_room_`];
    if (sceneKey.endsWith('_scene')) stems.push(`${sceneKey.slice(0, -'_scene'.length)}_room_`);
    return stems;
}

/** The layer's room files (`_room_00` in MM, `_room_0` in OoT); every room when it names none. */
export function roomFiles(base: O2rArchive, sceneKey: string, rooms: readonly number[]): string[] {
    const dir = sceneDir(base, sceneKey);
    if (!dir) return [];
    const prefixes = roomStems(sceneKey).map(s => dir + s);
    const out: string[] = [];
    for (const room of rooms) {
        for (const pre of prefixes) {
            const hit = [`${pre}${String(room).padStart(2, '0')}`, `${pre}${room}`].find(c =>
                base.has(c),
            );
            if (hit) {
                if (!out.includes(hit)) out.push(hit);
                break;
            }
        }
    }
    if (out.length) return out;
    return [...base.paths()]
        .filter(p => prefixes.some(pre => p.startsWith(pre)) && /^.*_room_\d+$/.test(p))
        .sort();
}

/* World-scale scenery and water lists kept in objects/ at scene coordinates (SCENE_EXTRA_DLS) */
export const SCENE_EXTRA_DLS: Readonly<Record<string, readonly string[]>> = {
    Z2_21MITURINMAE: [
        'objects/object_mtoride/gWoodfallSceneryFloorDL',
        'objects/object_mtoride/gWoodfallSceneryPoisonWallsDL',
        'objects/object_mtoride/gWoodfallSceneryTempleDL',
        'objects/object_mtoride/gWoodfallSceneryTempleEntrancesDL',
        'objects/object_mtoride/gWoodfallSceneryTempleRampAndPlatformDL',
        'objects/object_mtoride/gWoodfallSceneryPoisonWaterDL',
    ],
    Z2_GORON_HAKA: ['objects/object_oyu/gGoronGraveyardHotSpringWaterDL'],
};

const SCENE_DL = /scenes\/(?:nonmq|shared)\/[A-Za-z0-9_]+\/[A-Za-z0-9_]+DL_[0-9A-Fa-f]{6}/g;

/** The display lists a layer draws: those its room files name, in order, then a whole scene's
 * extra scenery. */
export function entryDisplayLists(
    base: O2rArchive,
    task: LayerTask,
    rooms: readonly string[],
): string[] {
    const seen = new Set<string>();
    const add = (dl: string) => {
        if (!seen.has(dl) && base.has(dl)) seen.add(dl);
    };
    for (const room of rooms) {
        const raw = base.read(room);
        if (!raw) continue;
        let text = '';
        for (let i = 0; i < raw.length; i += 0x2000) {
            text += String.fromCharCode(...raw.subarray(i, i + 0x2000));
        }
        for (const m of text.matchAll(SCENE_DL)) add(m[0]);
    }
    if (task.wholeScene) for (const dl of SCENE_EXTRA_DLS[task.sceneKey] ?? []) add(dl);
    return [...seen];
}

/** A scene vertex: position, texture coordinates, colour and alpha (or normal and splat weight). */
export interface SceneVertex {
    x: number;
    y: number;
    z: number;
    s: number;
    t: number;
    r: number;
    g: number;
    b: number;
    a: number;
}

/** One triangle with the state it was drawn in (render_layer_task's recorded tuple). */
export interface SceneTriangle {
    v: [SceneVertex, SceneVertex, SceneVertex];
    tex: string | null;
    tlut: string | null;
    cms: number;
    cmt: number;
    scaleS: number;
    scaleT: number;
    uls: number;
    ult: number;
    lighting: boolean;
    prim: [number, number, number, number];
    secTex: string | null;
    cms1: number;
    cmt1: number;
    uls1: number;
    ult1: number;
}

/** Triangles drawn together: translucent ones blend over what's below. */
export interface Batch {
    translucent: boolean;
    tris: SceneTriangle[];
}

const f32 = Math.fround;
const SUBFLOOR_DROP = 3.5;
const SUBFLOOR_PRIM: [number, number, number, number] = [158, 150, 134, 255];

/**
 * The scene's walkable collision (LOCO) as flat triangles 3.5 units under the floor: any real floor
 * wins the depth test, and floors that actors draw at run time don't leave holes in the map.
 */
/* the scene's collision header (LOCO): its vertex and polygon tables, or null */
function collisionOf(base: O2rArchive, sceneKey: string) {
    const dir = sceneDir(base, sceneKey);
    const prefix = dir ? `${dir}${sceneKey}CollisionHeader_` : null;
    const file = prefix ? [...base.paths()].find(p => p.startsWith(prefix)) : undefined;
    const raw = file ? base.read(file) : undefined;
    if (!raw || raw.length < 88 || String.fromCharCode(...raw.subarray(4, 8)) !== 'LOCO')
        return null;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const numVtx = view.getUint32(76, true);
    const offPoly = 80 + numVtx * 6;
    if (numVtx === 0 || offPoly + 4 > raw.length) return null;
    const numPolys = view.getUint32(offPoly, true);
    if (numPolys === 0 || offPoly + 4 + numPolys * 16 > raw.length) return null;
    return { view, numVtx, offPoly, numPolys };
}

const flatTriangle = (v: [SceneVertex, SceneVertex, SceneVertex]): SceneTriangle => ({
    v,
    tex: null,
    tlut: null,
    cms: 0,
    cmt: 0,
    scaleS: 1,
    scaleT: 1,
    uls: 0,
    ult: 0,
    lighting: true,
    prim: SUBFLOOR_PRIM,
    secTex: null,
    cms1: 0,
    cmt1: 0,
    uls1: 0,
    ult1: 0,
});

export function collisionSubfloor(base: O2rArchive, sceneKey: string): SceneTriangle[] {
    const col = collisionOf(base, sceneKey);
    if (!col) return [];
    const { view, numVtx, offPoly, numPolys } = col;
    const vertex = (i: number): SceneVertex => ({
        x: f32(view.getInt16(80 + i * 6, true)),
        y: f32(view.getInt16(80 + i * 6 + 2, true) - SUBFLOOR_DROP),
        z: f32(view.getInt16(80 + i * 6 + 4, true)),
        s: 0,
        t: 0,
        r: 255,
        g: 255,
        b: 255,
        a: 255,
    });
    const out: SceneTriangle[] = [];
    for (let p = 0; p < numPolys; p++) {
        const at = offPoly + 4 + p * 16;
        const poly = (k: number) => view.getInt16(at + k * 2, true);
        if (poly(5) / 32767 <= 0.42) continue;
        const idx = [poly(1) & 0x1fff, poly(2) & 0x1fff, poly(3) & 0x1fff];
        if (idx.some(i => i >= numVtx)) continue;
        const v: [SceneVertex, SceneVertex, SceneVertex] = [
            vertex(idx[0] ?? 0),
            vertex(idx[1] ?? 0),
            vertex(idx[2] ?? 0),
        ];
        if (numPolys > 24 && isVoidSquare(v)) continue;
        out.push(flatTriangle(v));
    }
    return out;
}

/* the catch-all out-of-bounds squares (|x|, |z| ≥ 1990, huge) a detailed scene doesn't need */
function isVoidSquare([a, b, c]: [SceneVertex, SceneVertex, SceneVertex]): boolean {
    const area2 = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z));
    return (
        area2 > 7_000_000 && [a, b, c].every(v => Math.abs(v.x) >= 1990 && Math.abs(v.z) >= 1990)
    );
}
