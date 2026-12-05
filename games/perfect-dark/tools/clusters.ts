/* Groups a background's rooms into vertical floor layers, one schematic SVG per layer. */
import { at, CHICAGO_BG, type RoomOutline } from './geometry.js';

export interface Cluster {
    slug: string;
    name: string;
    rooms: number[];
    yRange: [number, number];
    svgFile: string;
}

const MIN_SPLIT_SPAN = 420;
const MIN_SPLIT_ROOMS = 8;
const MIN_GAP = 240;
const ROOMS_EACH_SIDE = 3;
const MAX_SPLITS = 2;
const SINGLE_LAYER_PAD = 500;
const LAYER_PAD = 150;

/* Chicago's storm drains sit under the streets but overlap them in height. */
const CHICAGO_DRAINS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const CHICAGO_NOT_STREETS = new Set([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);

function chicagoClusters(outlines: Map<number, RoomOutline>): Cluster[] {
    const streets = [...outlines.keys()]
        .filter(r => !CHICAGO_NOT_STREETS.has(r))
        .sort((a, b) => a - b);
    return [
        {
            slug: 'chicago-streets',
            name: 'Streets & Alleys',
            rooms: streets,
            yRange: [-350, 600],
            svgFile: 'chicago-streets.svg',
        },
        {
            slug: 'chicago-drains',
            name: 'Storm Drains & Canal',
            rooms: CHICAGO_DRAINS,
            yRange: [-850, -350],
            svgFile: 'chicago-drains.svg',
        },
    ];
}

/** Indices (into rooms sorted by height) where a new layer starts: the two largest height gaps,
 * or the median when the rooms rise continuously. */
function chooseSplits(ys: number[]): number[] {
    const gaps: Array<{ diff: number; i: number }> = [];
    for (let i = ROOMS_EACH_SIDE; i < ys.length - ROOMS_EACH_SIDE; i++) {
        const diff = at(ys, i) - at(ys, i - 1);
        if (diff >= MIN_GAP) gaps.push({ diff, i });
    }
    /* Python sorted (diff, i) tuples in reverse: larger gap first, then the higher index. */
    gaps.sort((a, b) => b.diff - a.diff || b.i - a.i);
    const splits = gaps
        .slice(0, MAX_SPLITS)
        .map(g => g.i)
        .sort((a, b) => a - b);
    return splits.length > 0 ? splits : [Math.floor(ys.length / 2)];
}

function layeredClusters(bg: string, sorted: Array<[number, RoomOutline]>): Cluster[] {
    const bounds = [0, ...chooseSplits(sorted.map(([, o]) => o.medY)), sorted.length];
    const layers = bounds.length - 1;
    const names =
        layers === 2
            ? ['Lower Level', 'Upper Level']
            : ['Lower Decks', 'Mid Levels', 'Upper Levels'];
    const clusters: Cluster[] = [];
    for (let li = layers - 1; li >= 0; li--) {
        const slice = sorted.slice(at(bounds, li), at(bounds, li + 1));
        const slug = `${bg}-l${li + 1}`;
        clusters.push({
            slug,
            name: at(names, li),
            rooms: slice.map(([r]) => r).sort((a, b) => a - b),
            yRange: [
                Math.min(...slice.map(([, o]) => o.minY)) - LAYER_PAD,
                Math.max(...slice.map(([, o]) => o.maxY)) + LAYER_PAD,
            ],
            svgFile: `${slug}.svg`,
        });
    }
    return clusters;
}

/** Layers ordered upper first; rooms are split on large vertical gaps between floor heights. */
export function clusterFloors(bg: string, outlines: Map<number, RoomOutline>): Cluster[] {
    if (bg === CHICAGO_BG) return chicagoClusters(outlines);
    const sorted = [...outlines.entries()].sort(([, a], [, b]) => a.medY - b.medY);
    const ys = sorted.map(([, o]) => o.medY);
    const span = ys.length > 0 ? at(ys, ys.length - 1) - at(ys, 0) : 0;
    if (span >= MIN_SPLIT_SPAN && sorted.length >= MIN_SPLIT_ROOMS)
        return layeredClusters(bg, sorted);
    return [
        {
            slug: `${bg}-main`,
            name: 'Main Sector',
            rooms: sorted.map(([r]) => r),
            yRange: [at(ys, 0) - SINGLE_LAYER_PAD, at(ys, ys.length - 1) + SINGLE_LAYER_PAD],
            svgFile: `${bg}-main.svg`,
        },
    ];
}
