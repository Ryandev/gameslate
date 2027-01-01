import { describe, expect, it } from 'vitest';
import { PAD_IDS, PADS } from './index.js';
import { type PadId } from './index-schema.js';
import type { Pad, PadButton } from './types.js';

type Point = readonly [number, number];

function outlinePolygon(button: PadButton): Point[] {
    const outline = button.shapes.find(s => s.kind === 'outline');
    expect(outline?.attrs['d']).toBeTypeOf('string');
    return polygon(String(outline?.attrs['d']));
}

/** Bodies and shoulders use only absolute M, L, C and Z: sample each curve into a polygon. */
function polygon(d: string): Point[] {
    const tokens = d.match(/[A-Za-z]|-?\d+(?:\.\d+)?/g) ?? [];
    const points: Point[] = [];
    let at: Point = [0, 0];
    for (let i = 0; i < tokens.length;) {
        const command = tokens[i++];
        if (command === 'Z') continue;
        const n = command === 'C' ? 3 : 1;
        const pairs: Point[] = [];
        for (let k = 0; k < n; k++) pairs.push([Number(tokens[i++]), Number(tokens[i++])]);
        if (command === 'M' || command === 'L') {
            at = pairs[0] ?? at;
            points.push(at);
        } else {
            const [c1, c2, end] = pairs;
            expect(command).toBe('C');
            if (!c1 || !c2 || !end) throw new Error('short curve');
            for (let s = 1; s <= 24; s++) {
                const t = s / 24;
                const u = 1 - t;
                const mix = (axis: 0 | 1) =>
                    u * u * u * at[axis] +
                    3 * u * u * t * c1[axis] +
                    3 * u * t * t * c2[axis] +
                    t * t * t * end[axis];
                points.push([mix(0), mix(1)]);
            }
            at = end;
        }
    }
    return points;
}

function inside(point: Point, polygon: readonly Point[]): boolean {
    let isIn = false;
    for (let a = 0, b = polygon.length - 1; a < polygon.length; b = a++) {
        const [ax, ay] = polygon[a] ?? [0, 0];
        const [bx, by] = polygon[b] ?? [0, 0];
        if (
            ay > point[1] !== by > point[1] &&
            point[0] < ((bx - ax) * (point[1] - ay)) / (by - ay) + ax
        ) {
            isIn = !isIn;
        }
    }
    return isIn;
}

const PAIRS: ReadonlyArray<readonly [PadId, string, string]> = [
    ['ps', 'L2', 'L1'],
    ['ps', 'R2', 'R1'],
    ['xbox', 'LT', 'LB'],
    ['xbox', 'RT', 'RB'],
];

function button(pad: Pad, id: string): PadButton {
    const found = pad.buttons.find(b => b.id === id);
    if (!found) throw new Error(`${pad.id} has no ${id}`);
    return found;
}

describe.each(PAIRS)("PADREF-75: the %s pad's %s runs down under %s", (padId, second, first) => {
    const pad = PADS[padId];
    const lower = outlinePolygon(button(pad, second));
    const upper = outlinePolygon(button(pad, first));
    const xs = (points: readonly Point[]) => points.map(p => p[0]);
    const ys = (points: readonly Point[]) => points.map(p => p[1]);

    it("ends its sides under the first button's fill", () => {
        const lowest = Math.max(...ys(lower));
        const feet = lower.filter(p => p[1] === lowest);
        expect(feet.length).toBeGreaterThan(1);
        for (const foot of feet) expect(inside(foot, upper)).toBe(true);
    });

    it("stays inside the first button's width and above its lower edge", () => {
        expect(Math.min(...xs(lower))).toBeGreaterThan(Math.min(...xs(upper)));
        expect(Math.max(...xs(lower))).toBeLessThan(Math.max(...xs(upper)));
        expect(Math.max(...ys(lower))).toBeLessThan(Math.max(...ys(upper)));
    });

    it("stays inside the drawing's box", () => {
        const [x, y, w, h] = pad.viewBox.split(' ').map(Number);
        expect(Math.min(...xs(lower))).toBeGreaterThanOrEqual(x ?? NaN);
        expect(Math.min(...ys(lower))).toBeGreaterThanOrEqual(y ?? NaN);
        expect(Math.max(...xs(lower))).toBeLessThanOrEqual((x ?? NaN) + (w ?? NaN));
        expect(Math.max(...ys(lower))).toBeLessThanOrEqual((y ?? NaN) + (h ?? NaN));
    });

    it('is drawn before the first button, so the first covers it', () => {
        const ids = pad.buttons.map(b => b.id);
        expect(ids.indexOf(second)).toBeGreaterThanOrEqual(0);
        expect(ids.indexOf(first)).toBeGreaterThan(ids.indexOf(second));
    });
});

/* the N64's end a hair outside, as it was approved: under the two lines, where nothing shows */
const TUCKED = PAD_IDS.filter(id => id !== 'n64');

describe.each(TUCKED)("PADREF-75: the %s pad's shoulder buttons", padId => {
    it('end inside the body, so no corner of one shows beside it', () => {
        const pad = PADS[padId];
        const body = polygon(pad.body);
        const second = new Set(PAIRS.filter(p => p[0] === padId).map(p => p[1]));
        const shoulders = pad.buttons.filter(b => b.layer === 'behind' && !second.has(b.id));
        expect(shoulders.length).toBeGreaterThanOrEqual(2);
        const loose = shoulders.flatMap(b => {
            const points = outlinePolygon(b);
            /* where its two sides stop: the path's first point and its last */
            return [points[0], points.at(-1)]
                .filter(p => p === undefined || !inside(p, body))
                .map(p => `${b.id} ends at ${String(p)}`);
        });
        expect(loose).toEqual([]);
    });

    it('start their lines on themselves, not in the air beside', () => {
        const away = PADS[padId].buttons
            .filter(b => b.layer === 'behind')
            .flatMap(b => {
                const points = outlinePolygon(b);
                const near = Math.min(...points.map(([x, y]) => Math.hypot(x - b.x, y - b.y)));
                return inside([b.x, b.y], points) || near <= 2 ? [] : [`${b.id}: ${near} away`];
            });
        expect(away).toEqual([]);
    });
});
