import { num } from '../../shared/tools/py.js';
import { computeAffine } from './affine.js';
import type { Affine } from './affine.js';
import type { RoomGeom, SceneGeom } from './inputs.js';
import { at } from './seq.js';

/* Splits a scene's rooms into floor layers by their median height. */

export interface LayerPlan {
    slug: string;
    name: string;
    rooms: number[];
    yRange: [number, number];
    svg: string;
    /** Set when the layer is framed on its own rooms rather than the whole scene. */
    ownAffine?: Affine;
}

export type RoomEntry = [number, RoomGeom];

const GROTTO_Y_PAD = 300;
const SINGLE_Y_PAD = 500;
const FLOOR_Y_PAD = 120;
const MIN_MULTI_FLOOR_SPAN = 260;
const MIN_MULTI_FLOOR_ROOMS = 6;
const MIN_FLOOR_GAP = 160;
const MAX_SPLITS = 2;

const byNumber = (a: number, b: number): number => a - b;
const sortedNumbers = (xs: Iterable<number>): number[] => [...new Set(xs)].sort(byNumber);

export const roomEntries = (scene: SceneGeom): RoomEntry[] =>
    Object.entries(scene.rooms).map(([k, v]) => [Number(k), v]);

/** Rooms in scene order, stably sorted by median height. */
export const roomsByHeight = (rooms: RoomEntry[]): RoomEntry[] =>
    [...rooms].sort((a, b) => num(a[1].med_y) - num(b[1].med_y));

function mergeUnassigned(layers: LayerPlan[], allRooms: number[], assigned: Set<number>): void {
    const unassigned = sortedNumbers(allRooms.filter(r => !assigned.has(r)));
    const first = layers[0];
    if (unassigned.length && first) first.rooms = [...first.rooms, ...unassigned].sort(byNumber);
}

function planGrottos(locId: string, scene: SceneGeom, rooms: RoomEntry[]): LayerPlan[] {
    const layers: LayerPlan[] = [];
    const assigned = new Set<number>();
    for (const [r, room] of [...rooms].sort((a, b) => a[0] - b[0])) {
        assigned.add(r);
        const points = room.loops.flat();
        const xs = points.map(p => num(p[0]));
        const zs = points.map(p => num(p[1]));
        const slug = `${locId}-r${r}`;
        layers.push({
            slug,
            name: `Grotto ${r + 1}`,
            rooms: [r],
            yRange: [
                Math.trunc(num(room.min_y) - GROTTO_Y_PAD),
                Math.trunc(num(room.max_y) + GROTTO_Y_PAD),
            ],
            svg: `${slug}.svg`,
            ownAffine: computeAffine({
                xMin: Math.min(...xs),
                xMax: Math.max(...xs),
                zMin: Math.min(...zs),
                zMax: Math.max(...zs),
            }),
        });
    }
    mergeUnassigned(layers, scene.all_rooms, assigned);
    return layers;
}

function planSingle(locId: string, scene: SceneGeom, ys: number[]): LayerPlan[] {
    const rooms = sortedNumbers([...scene.all_rooms, ...Object.keys(scene.rooms).map(Number)]);
    const yLo = ys.length ? at(ys, 0) : 0;
    const yHi = ys.length ? at(ys, -1) : 0;
    return [
        {
            slug: `${locId}-main`,
            name: 'Main Floor',
            rooms,
            yRange: [Math.trunc(yLo - SINGLE_Y_PAD), Math.trunc(yHi + SINGLE_Y_PAD)],
            svg: `${locId}-main.svg`,
        },
    ];
}

/** Indexes where the biggest height jumps (≥ MIN_FLOOR_GAP) between consecutive rooms fall. */
function floorSplits(ys: number[]): number[] {
    const gaps: Array<[number, number]> = [];
    for (let i = 2; i < ys.length - 2; i++) {
        const diff = at(ys, i) - at(ys, i - 1);
        if (diff >= MIN_FLOOR_GAP) gaps.push([diff, i]);
    }
    gaps.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    const splits = gaps
        .slice(0, MAX_SPLITS)
        .map(g => g[1])
        .sort(byNumber);
    return splits.length ? splits : [Math.floor(ys.length / 2)];
}

const TWO_FLOOR_NAMES = ['Lower Floors', 'Upper Floors'];
const THREE_FLOOR_NAMES = ['Lower Floors (B1/1F)', 'Mid Floors (2F)', 'Upper Floors (3F+)'];

function planFloors(locId: string, scene: SceneGeom, sorted: RoomEntry[]): LayerPlan[] {
    const ys = sorted.map(e => num(e[1].med_y));
    const bounds = [0, ...floorSplits(ys), sorted.length];
    const nLayers = bounds.length - 1;
    const names = nLayers === 2 ? TWO_FLOOR_NAMES : THREE_FLOOR_NAMES;
    const layers: LayerPlan[] = [];
    const assigned = new Set<number>();
    for (let li = nLayers - 1; li >= 0; li--) {
        const sub = sorted.slice(bounds[li], bounds[li + 1]);
        const rooms = sub.map(e => e[0]).sort(byNumber);
        rooms.forEach(r => assigned.add(r));
        const yLo = Math.trunc(Math.min(...sub.map(e => num(e[1].min_y))) - FLOOR_Y_PAD);
        const yHi = Math.trunc(Math.max(...sub.map(e => num(e[1].max_y))) + FLOOR_Y_PAD);
        const slug = `${locId}-l${li + 1}`;
        layers.push({ slug, name: at(names, li), rooms, yRange: [yLo, yHi], svg: `${slug}.svg` });
    }
    mergeUnassigned(layers, scene.all_rooms, assigned);
    return layers;
}

export function planLayers(locId: string, scene: SceneGeom): LayerPlan[] {
    const rooms = roomEntries(scene);
    const sorted = roomsByHeight(rooms);
    const ys = sorted.map(e => num(e[1].med_y));
    const ySpan = ys.length ? at(ys, -1) - at(ys, 0) : 0;
    if (locId === 'grottos' && sorted.length > 1) return planGrottos(locId, scene, rooms);
    if (ySpan < MIN_MULTI_FLOOR_SPAN || sorted.length < MIN_MULTI_FLOOR_ROOMS) {
        return planSingle(locId, scene, ys);
    }
    return planFloors(locId, scene, sorted);
}
