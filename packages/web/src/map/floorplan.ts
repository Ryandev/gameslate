/*
 * Registry floorplans: the C1-safe SVG-to-vector-shapes parser the map draws with, re-inked for
 * the printed field manual look, and the room polygons a tap or a nudge highlight is matched to.
 */
import {
    CELL_AREAS_ATTR,
    GROUND_ATTR,
    guardNotNull,
    HEIGHTS_MAX_ABS,
    HEIGHTS_REACH_ATTR,
    WALLS_ATTR,
} from '@mabelguide/sdk';
import { parseSvgDocument, UNSAFE_SVG } from './svg-document.js';

/* The registry floorplans' inks, as the map's own CSS variables (styles.css, --plan-*), so the
 * app's palette and a game's theme recolour a floorplan without touching its shapes. */
const PLAN_INKS: Record<string, string> = {
    '#090d16': 'var(--plan-ground)',
    '#131c2e': 'var(--plan-fill)',
    '#0a192f': 'var(--plan-water)',
    '#1e3a5f': 'var(--plan-water-line)',
    '#0e1624': 'var(--plan-fill-alt)',
    '#1c2a42': 'var(--plan-fill-deep)',
    '#13263e': 'var(--plan-room)',
    '#38bdf8': 'var(--plan-line)',
    '#7dd3fc': 'var(--plan-line-strong)',
    '#64748b': 'var(--plan-line-muted)',
};

/** The inks meant for fills, as the map's variables: a stroke in one is not a line (MAP-240). */
export const FILL_INKS: ReadonlySet<string> = new Set(
    Object.values(PLAN_INKS).filter(ink => !ink.includes('line')),
);

export interface ParsedPolygon {
    pointsAttr: string;
    pts: Array<[number, number]>;
}

export interface VectorShape {
    kind: 'rect' | 'line' | 'polygon' | 'polyline' | 'circle' | 'path';
    attrs: Record<string, string>;
    /* fill and stroke go in a style, not attributes: a CSS variable in a presentation attribute
     * isn't something every browser reads (Safari on the phones and tablets this runs on) */
    paint: { fill?: string; stroke?: string };
    /** the map cell it draws (`data-cell`, on it or a group round it), for MAP-19 */
    cell?: string;
    /** the layer this is of the drawing's heights (`data-ground`, `data-walls`): the app that
     * shades by height draws it itself (MAP-71) */
    role?: 'ground' | 'walls';
}

export interface ParsedVectorFloorplan {
    /** the reach of the drawing's heights file, when it has one (MAP-76) */
    heightsReach?: number;
    shapes: VectorShape[];
    /** shapes never drawn: each its cell's area, for marking cells (MAP-29, the sdk's
     * `cellAreas` layer) */
    cellAreas: VectorShape[];
    activePolys: ParsedPolygon[];
}

function mapSvgColor(raw: string | null | undefined): string | undefined {
    if (!raw) return undefined;
    const trimmed = raw.trim();
    if (trimmed === 'none') return 'none';
    if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) {
        return PLAN_INKS[trimmed.toLowerCase()] ?? trimmed;
    }
    return undefined;
}

/* a stroke's own opacity, as a number from 0 to 1 */
function opacityOf(v: string | null): string | undefined {
    const n = cleanNumAttr(v);
    return n === undefined ? undefined : String(Math.min(1, Math.max(0, Number(n))));
}

function cleanNumAttr(v: string | null): string | undefined {
    if (v === null) return undefined;
    const n = Number(v.trim());
    return Number.isFinite(n) ? String(n) : undefined;
}

interface InheritedStyle {
    fill?: string;
    stroke?: string;
    strokeWidth?: string;
    strokeOpacity?: string;
    opacity?: string;
    lineJoin?: string;
}

/** An element's style over what its group passes down, re-inked for the field-manual look. */
function styleOf(el: Element, inherited: InheritedStyle): InheritedStyle {
    const rawSw = cleanNumAttr(el.getAttribute('stroke-width')) ?? inherited.strokeWidth;
    const rawOp = cleanNumAttr(el.getAttribute('opacity')) ?? inherited.opacity;
    const strokeOpacity = opacityOf(el.getAttribute('stroke-opacity')) ?? inherited.strokeOpacity;
    return {
        fill: mapSvgColor(el.getAttribute('fill')) ?? inherited.fill,
        stroke: mapSvgColor(el.getAttribute('stroke')) ?? inherited.stroke,
        /* legacy 1.5 active stroke -> 1.65 and 0.5 ghost opacity -> 0.7 for crisp vellum contrast */
        strokeWidth: rawSw === '1.5' ? '1.65' : rawSw,
        ...(strokeOpacity !== undefined ? { strokeOpacity } : {}),
        opacity: rawOp === '0.5' ? '0.7' : rawOp,
        lineJoin: el.getAttribute('stroke-linejoin') === 'round' ? 'round' : inherited.lineJoin,
    };
}

/** A drawn shape's paint, its fill and stroke. */
function paintOf(style: InheritedStyle): VectorShape['paint'] {
    const paint: VectorShape['paint'] = {};
    if (style.fill) paint.fill = style.fill;
    if (style.stroke && style.stroke !== 'none') paint.stroke = style.stroke;
    return paint;
}

/** Presentation attributes for a drawn shape; strokes never scale with zoom. */
function presentationAttrs(style: InheritedStyle): Record<string, string> {
    const attrs: Record<string, string> = {};
    if (style.stroke && style.stroke !== 'none') {
        attrs.strokeWidth = style.strokeWidth ?? '1.2';
        attrs.vectorEffect = 'non-scaling-stroke';
    }
    if (style.strokeOpacity !== undefined && style.stroke && style.stroke !== 'none')
        attrs.strokeOpacity = style.strokeOpacity;
    if (style.opacity) attrs.opacity = style.opacity;
    if (style.lineJoin) attrs.strokeLinejoin = style.lineJoin;
    return attrs;
}

/* Numeric geometry attributes, all required (rect x/y default to 0). */
function numbers(el: Element, names: readonly string[], defaults: Record<string, string> = {}) {
    const out: Record<string, string> = {};
    for (const name of names) {
        const v = cleanNumAttr(el.getAttribute(name)) ?? defaults[name];
        if (!v) return null;
        out[name] = v;
    }
    return out;
}

const POINTS_RE = /^[0-9eE+.,\-\s]+$/;
const PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+.,\-\s]+$/;

/** The geometry of one drawable element, or null when it's missing or not plain numbers. */
function geometryOf(el: Element, kind: VectorShape['kind']): Record<string, string> | null {
    switch (kind) {
        case 'rect':
            return numbers(el, ['x', 'y', 'width', 'height'], { x: '0', y: '0' });
        case 'line':
            return numbers(el, ['x1', 'y1', 'x2', 'y2']);
        case 'circle':
            return numbers(el, ['cx', 'cy', 'r']);
        case 'polygon':
        case 'polyline': {
            const points = el.getAttribute('points')?.trim();
            return points && POINTS_RE.test(points) ? { points } : null;
        }
        case 'path': {
            const d = el.getAttribute('d')?.trim();
            return d && PATH_RE.test(d) ? { d } : null;
        }
    }
}

const SHAPE_KINDS = new Set<string>(['rect', 'line', 'polygon', 'polyline', 'circle', 'path']);
const isShapeKind = (tag: string): tag is VectorShape['kind'] => SHAPE_KINDS.has(tag);

/* a cell id as the sdk's MapCellIdSchema takes it; anything else tags no cell */
const CELL_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const cellOf = (el: Element, inherited: string | undefined) => {
    const own = el.getAttribute('data-cell');
    return own !== null && CELL_RE.test(own) ? own : inherited;
};

/** the cell a group tags, whether it's a cell-areas group (MAP-29), and the heights layer */
interface Within {
    cell?: string;
    areas: boolean;
    role?: VectorShape['role'];
}

const roleOf = (el: Element): VectorShape['role'] | undefined =>
    el.hasAttribute(GROUND_ATTR) ? 'ground' : el.hasAttribute(WALLS_ATTR) ? 'walls' : undefined;

/* what a group passes down to its children, beside its style */
function groupWithin(el: Element, cell: string | undefined, within: Within): Within {
    const role = roleOf(el) ?? within.role;
    return {
        ...(cell !== undefined ? { cell } : {}),
        areas: within.areas || el.hasAttribute(CELL_AREAS_ATTR),
        ...(role ? { role } : {}),
    };
}

/* Groups pass their style and cell down; anything that isn't a known shape (text, scripts...) is
 * dropped. */
function walkShapes(
    el: Element,
    inherited: InheritedStyle,
    into: { shapes: VectorShape[]; cellAreas: VectorShape[] },
    within: Within = { areas: false },
): void {
    const tag = el.tagName.toLowerCase();
    const style = styleOf(el, inherited);
    const cell = cellOf(el, within.cell);
    const inAreas = within.areas;
    if (tag === 'g' || tag === 'svg') {
        const inside = groupWithin(el, cell, within);
        for (const child of Array.from(el.children)) walkShapes(child, style, into, inside);
        return;
    }
    if (!isShapeKind(tag)) return;
    const geometry = geometryOf(el, tag);
    /* an area with no cell marks nothing */
    if (inAreas && cell === undefined) return;
    if (geometry)
        (inAreas ? into.cellAreas : into.shapes).push({
            kind: tag,
            attrs: { ...presentationAttrs(style), ...geometry },
            paint: paintOf(style),
            ...(cell !== undefined ? { cell } : {}),
            ...(within.role ? { role: within.role } : {}),
        });
}

/* the reach the SVG says its heights have: a positive number or nothing (the file is the
 * plugin's; the SVG is the writer's, but both are read as untrusted here) */
function reachOf(svgRoot: Element): number | undefined {
    const raw = svgRoot.getAttribute(HEIGHTS_REACH_ATTR);
    const n = raw === null || raw.trim() === '' ? NaN : Number(raw);
    return n > 0 && n <= HEIGHTS_MAX_ABS ? n : undefined;
}

/**
 * C1-safe XML -> pure geometric vector floorplan parser.
 * Never uses `innerHTML` / `dangerouslySetInnerHTML`, strips any scripts/events/text clutter,
 * and renders native `<svg>` vector primitives with `vector-effect="non-scaling-stroke"` so
 * zooming up to 8× stays 100% razor-sharp on Retina screens!
 */
export function parseVectorFloorplan(rawSvg: string): ParsedVectorFloorplan | null {
    if (UNSAFE_SVG.test(rawSvg)) {
        return null;
    }
    const activePolys = parseActivePolygons(rawSvg);
    if (typeof DOMParser === 'undefined') {
        return { shapes: [], cellAreas: [], activePolys };
    }
    const doc = parseSvgDocument(rawSvg);
    const svgRoot = doc.querySelector('svg');
    if (!svgRoot || doc.querySelector('parsererror')) {
        return null;
    }

    const into: { shapes: VectorShape[]; cellAreas: VectorShape[] } = { shapes: [], cellAreas: [] };
    walkShapes(svgRoot, {}, into);
    const reach = reachOf(svgRoot);
    return { ...into, activePolys, ...(reach !== undefined ? { heightsReach: reach } : {}) };
}

function parseActivePolygons(svgText: string): ParsedPolygon[] {
    const out: ParsedPolygon[] = [];
    const activeGroupMatch = svgText.match(/<g fill="#13263e"[\s\S]*?<\/g>/i);
    const scope = activeGroupMatch ? activeGroupMatch[0] : svgText;
    const polyMatches = scope.matchAll(/<polygon\s+points="([^"]+)"/gi);
    for (const m of polyMatches) {
        const captured = m[1];
        guardNotNull(captured, 'a polygon match has no points group');
        const attr = captured.trim();
        const pts: Array<[number, number]> = [];
        for (const pair of attr.split(/\s+/)) {
            const [xs, ys] = pair.split(',');
            const x = Number(xs);
            const y = Number(ys);
            if (Number.isFinite(x) && Number.isFinite(y)) {
                pts.push([x, y]);
            }
        }
        if (pts.length >= 3) {
            out.push({ pointsAttr: attr, pts });
        }
    }
    return out;
}

export function pointInPolygon(u: number, v: number, pts: Array<[number, number]>): boolean {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const pi = pts[i];
        const pj = pts[j];
        guardNotNull(pi, () => `no polygon point at ${i}`);
        guardNotNull(pj, () => `no polygon point at ${j}`);
        const [xi, yi] = pi;
        const [xj, yj] = pj;
        const intersect = yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi + 1e-9) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

export function findContainingOrNearestPolygon(
    u: number,
    v: number,
    polys: ParsedPolygon[],
): ParsedPolygon | null {
    for (const poly of polys) {
        if (pointInPolygon(u, v, poly.pts)) return poly;
    }
    let best: ParsedPolygon | null = null;
    let bestDist = Infinity;
    for (const poly of polys) {
        for (const [px, py] of poly.pts) {
            const d = Math.hypot(px - u, py - v);
            if (d < bestDist) {
                bestDist = d;
                best = poly;
            }
        }
    }
    return bestDist < 85 ? best : null;
}
