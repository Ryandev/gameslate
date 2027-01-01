import type { ParsedVectorFloorplan, VectorShape } from './floorplan.js';
import type { MapView3D } from './map-projection.js';
import type { MapPanelProps } from './map-types.js';
import { guard } from '@mabelguide/sdk';

/*
 * MAP-29, MAP-30: the cells a list's rows are, marked on the map: each cell left to find under a
 * pale veil, the cells a tap on the list opened the map on outlined in the theme's gold. A cell's
 * shape is its area in the drawing's cell-areas layer, where the drawing has one for it, else the
 * filled shapes the drawing draws it with.
 */

export interface Bounds {
    minU: number;
    minV: number;
    maxU: number;
    maxV: number;
}

/* shapes with an area: a line marks nothing */
const AREA_KINDS = new Set<VectorShape['kind']>(['rect', 'polygon', 'path', 'circle']);

const isFilled = (s: VectorShape) => s.paint.fill !== undefined && s.paint.fill !== 'none';

/** Each named cell's shapes in the drawing; a cell the drawing doesn't have is left out. */
export function cellShapes(
    plan: ParsedVectorFloorplan,
    cells: ReadonlySet<string>,
): Map<string, VectorShape[]> {
    const byCell = new Map<string, VectorShape[]>();
    const add = (s: VectorShape, into: Map<string, VectorShape[]>) => {
        if (s.cell === undefined || !cells.has(s.cell) || !AREA_KINDS.has(s.kind)) return;
        into.set(s.cell, [...(into.get(s.cell) ?? []), s]);
    };
    for (const s of plan.cellAreas) add(s, byCell);
    const drawn = new Map<string, VectorShape[]>();
    /* a drawn shape is an area only when filled: a wall's stroked path isn't */
    for (const s of plan.shapes) if (isFilled(s)) add(s, drawn);
    for (const [cell, shapes] of drawn) if (!byCell.has(cell)) byCell.set(cell, shapes);
    return byCell;
}

const num = (v: string | undefined): number => (v === undefined ? NaN : Number(v));

/* a path command's points: a curve's control points with its end, whose box holds the curve */
const PAIRS: Record<string, number> = { M: 1, L: 1, T: 1, S: 2, Q: 2, C: 3 };

function pathStep(cmd: string, take: () => number, at: [number, number]): Array<[number, number]> {
    const rel = cmd === cmd.toLowerCase();
    const [x, y] = at;
    const up = cmd.toUpperCase();
    if (up === 'H') return [[rel ? x + take() : take(), y]];
    if (up === 'V') return [[x, rel ? y + take() : take()]];
    const skip = up === 'A' ? 5 : 0;
    for (let k = 0; k < skip; k++) take();
    const pairs = up === 'A' ? 1 : PAIRS[up];
    guard(pairs !== undefined, `a map cell's path has a command it can't read: ${cmd}`);
    const out: Array<[number, number]> = [];
    for (let k = 0; k < pairs; k++) {
        const nx = take();
        const ny = take();
        out.push(rel ? [x + nx, y + ny] : [nx, ny]);
    }
    return out;
}

/* a path's points; a cell drawn by a path it can't read fails loud, never reads as off the map */
function pathPoints(d: string): Array<[number, number]> {
    const tokens = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? [];
    const pts: Array<[number, number]> = [];
    let at: [number, number] = [0, 0];
    let cmd = '';
    let i = 0;
    const take = () => {
        const n = Number(tokens[i++]);
        /* eslint-disable-next-line mabel/no-manual-guard -- once per coordinate: the message is built only when it fails */
        if (!Number.isFinite(n)) throw new Error(`a map cell's path ends early: ${d}`);
        return n;
    };
    while (i < tokens.length) {
        const t = tokens[i] ?? '';
        if (/^[A-Za-z]$/.test(t)) {
            cmd = t;
            i++;
            if (cmd === 'Z' || cmd === 'z') continue;
        }
        const step = pathStep(cmd, take, at);
        pts.push(...step);
        at = step[step.length - 1] ?? at;
    }
    return pts;
}

function shapePoints(s: VectorShape): Array<[number, number]> | null {
    const a = s.attrs;
    switch (s.kind) {
        case 'rect': {
            const [x, y, w, h] = [num(a.x), num(a.y), num(a.width), num(a.height)];
            return [
                [x, y],
                [x + w, y + h],
            ];
        }
        case 'circle': {
            const [cx, cy, r] = [num(a.cx), num(a.cy), num(a.r)];
            return [
                [cx - r, cy - r],
                [cx + r, cy + r],
            ];
        }
        case 'polygon':
        case 'polyline':
            return (a.points ?? '')
                .trim()
                .split(/[\s,]+/)
                .map(Number)
                .reduce<Array<[number, number]>>(
                    (out, n, i, all) => (i % 2 === 0 ? [...out, [n, all[i + 1] ?? NaN]] : out),
                    [],
                );
        case 'path':
            return a.d === undefined ? null : pathPoints(a.d);
        case 'line':
            return null;
    }
}

/** The box round some shapes, or null when none has a point. */
export function shapesBounds(shapes: Iterable<VectorShape>): Bounds | null {
    let b: Bounds | null = null;
    for (const s of shapes)
        for (const [u, v] of shapePoints(s) ?? []) {
            if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
            b = b
                ? {
                      minU: Math.min(b.minU, u),
                      minV: Math.min(b.minV, v),
                      maxU: Math.max(b.maxU, u),
                      maxV: Math.max(b.maxV, v),
                  }
                : { minU: u, minV: v, maxU: u, maxV: v };
        }
    return b;
}

/** The box round the named cells' shapes, or null when the drawing has none of them. */
export const cellsBounds = (plan: ParsedVectorFloorplan, cells: readonly string[]): Bounds | null =>
    shapesBounds([...cellShapes(plan, new Set(cells)).values()].flat());

/* the shape's geometry alone: a drawn shape's own opacity or stroke width isn't the mark's */
const GEOMETRY = ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'points', 'd'];
const geometryOf = (s: VectorShape) =>
    Object.fromEntries(Object.entries(s.attrs).filter(([k]) => GEOMETRY.includes(k)));

function MarkShape({ shape: s, className }: { shape: VectorShape; className: string }) {
    const props = {
        ...geometryOf(s),
        className,
        'data-cell': s.cell,
        vectorEffect: 'non-scaling-stroke',
    };
    switch (s.kind) {
        case 'rect':
            return <rect {...props} />;
        case 'polygon':
            return <polygon {...props} />;
        case 'circle':
            return <circle {...props} />;
        case 'path':
            return <path {...props} />;
        case 'line':
        case 'polyline':
            return null;
    }
}

/** The veil over each cell left, a dashed edge round each not read and the gold edge round each
 * picked one, over the base map. */
export function MapCellMarks({
    plan,
    view,
    left,
    unread = new Set(),
    picked,
}: {
    plan: ParsedVectorFloorplan;
    view: Pick<MapView3D, 'vbW' | 'vbH'>;
    left: ReadonlySet<string>;
    /** cells whose state isn't read: a dashed edge, never drawn like a cell found */
    unread?: ReadonlySet<string>;
    picked: ReadonlySet<string>;
}) {
    if (left.size === 0 && unread.size === 0 && picked.size === 0) return null;
    const veiled = cellShapes(plan, left);
    const unknown = cellShapes(plan, unread);
    const edged = cellShapes(plan, picked);
    return (
        <svg
            className="map-cell-marks"
            viewBox={`0 0 ${view.vbW} ${view.vbH}`}
            preserveAspectRatio="none"
        >
            {[...veiled].flatMap(([cell, shapes]) =>
                shapes.map((s, i) => (
                    <MarkShape key={`l-${cell}-${i}`} shape={s} className="map-cell-left" />
                )),
            )}
            {[...unknown].flatMap(([cell, shapes]) =>
                shapes.map((s, i) => (
                    <MarkShape key={`u-${cell}-${i}`} shape={s} className="map-cell-unread" />
                )),
            )}
            {/* the gold over a dark line, so it reads on gold art and on the veil alike */}
            {[...edged].flatMap(([cell, shapes]) =>
                shapes.flatMap((s, i) => [
                    <MarkShape
                        key={`pu-${cell}-${i}`}
                        shape={s}
                        className="map-cell-picked-under"
                    />,
                    <MarkShape key={`p-${cell}-${i}`} shape={s} className="map-cell-picked" />,
                ]),
            )}
        </svg>
    );
}

/** The marks as the map's viewport draws them: none turned or tilted, where a flat mark would
 * sit off its cell (MAP-29), nor before the floor's drawing is read. */
export function ViewportCellMarks(p: {
    plan: ParsedVectorFloorplan | null;
    view: Pick<MapView3D, 'vbW' | 'vbH'>;
    tilted: boolean;
    marks: Pick<MapPanelProps, 'cellsLeft' | 'cellsUnread' | 'cellFocus'>;
}) {
    if (p.tilted || !p.plan) return null;
    return (
        <MapCellMarks
            plan={p.plan}
            view={p.view}
            left={p.marks.cellsLeft}
            unread={p.marks.cellsUnread}
            picked={new Set(p.marks.cellFocus?.cells ?? [])}
        />
    );
}
