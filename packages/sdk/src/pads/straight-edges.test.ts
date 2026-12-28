import { describe, expect, it } from 'vitest';
import { PADS } from './index.js';

type Point = readonly [number, number];

/* where a command that isn't a curve leaves the pen */
function movedTo(command: string, n: number[], [x, y]: Point): Point {
    const last = n.at(-1) ?? 0;
    if (command === 'H') return [last, y];
    if (command === 'V') return [x, last];
    return n.length < 2 ? [x, y] : [n.at(-2) ?? 0, last];
}

/* Every straight edge of a path that is written as a curve: its two handles lie on the line from
 * its start to its end. */
function flatCurves(d: string): string[] {
    const flat: string[] = [];
    let at: Point = [0, 0];
    for (const [, command = '', args = ''] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
        const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
        for (let i = 0; command === 'C' && i < n.length; i += 6) {
            const [a, b, end] = [0, 2, 4].map((k): Point => [n[i + k] ?? 0, n[i + k + 1] ?? 0]);
            if (isStraight(at, end, [a, b])) flat.push(`${at.join()} to ${end?.join()}`);
            at = end ?? at;
        }
        if (command !== 'C') at = movedTo(command, n, at);
    }
    return flat;
}

function isStraight([x0, y0]: Point, end: Point | undefined, handles: (Point | undefined)[]) {
    const [x, y] = end ?? [0, 0];
    return handles.every(
        h => h && Math.abs((x - x0) * (h[1] - y0) - (y - y0) * (h[0] - x0)) < 1e-6,
    );
}

describe('PADREF-99: a straight edge of a controller is written as a line', () => {
    it('finds a flat curve', () => {
        expect(flatCurves('M126 232C150 232 176 232 200 232')).toEqual(['126,232 to 200,232']);
        expect(flatCurves('M10 20H50C60 20 70 20 80 20')).toEqual(['50,20 to 80,20']);
        expect(flatCurves('M200 62C176 62 150 62 126 56')).toEqual([]);
    });

    it.each(Object.values(PADS).map(p => [p.id, p] as const))('PADREF-99: %s', (_, pad) => {
        const shapes = [...pad.decor, ...pad.buttons.flatMap(b => b.shapes)];
        const paths = [pad.body, ...shapes.flatMap(s => (s.tag === 'path' ? [s.attrs.d] : []))];
        expect(paths.flatMap(d => flatCurves(String(d)))).toEqual([]);
    });
});
