import { describe, expect, it } from 'vitest';
import { PAD_IDS, PADS } from './index.js';
import { type PadId } from './index-schema.js';

const outlineOf = (pad: PadId, id: string, only?: string) => {
    const button = PADS[pad].buttons.find(b => b.id === id);
    const shapes = button?.shapes.filter(s => s.kind === 'outline' && s.tag === 'path') ?? [];
    const d = shapes.map(s => String(s.attrs.d)).find(text => (only ? text.includes(only) : true));
    return d ?? '';
};

/** The x extent of a path of absolute M, C and Z only (a curve's x is monotone in ours). */
const spanX = (d: string): [number, number] => {
    const xs = [...d.matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map(m => Number(m[1]));
    return [Math.min(...xs), Math.max(...xs)];
};
const centreX = (d: string) => {
    const [a, b] = spanX(d);
    return (a + b) / 2;
};

describe('PADREF-77: the D-pad cross has a touch of corner radius', () => {
    for (const pad of PAD_IDS) {
        it(`${pad}: eight rounded outer corners at an eighth of the arm width, inside joins sharp`, () => {
            const d = outlineOf(pad, 'dpad', 'h');
            const arcs = [...d.matchAll(/a(\d+(?:\.\d+)?) \1 0 0 1 /g)];
            expect(arcs).toHaveLength(8);
            const radius = Number(arcs[0]?.[1]);
            /* the top arm's flat end is the arm's width less a radius at each corner */
            const flat = Number(/^M[\d.]+ [\d.]+h([\d.]+)/.exec(d)?.[1]);
            expect(radius).toBeCloseTo((flat + 2 * radius) / 8, 5);
            /* the four inside joins are the ends of straight runs: no arc there */
            expect(d.match(/a/g)).toHaveLength(8);
        });
    }
});

describe('PADREF-78: L2 and R2 are centred on L1 and R1', () => {
    it('ps: each pair has the same centre x, in the drawing and in the letter', () => {
        for (const [back, front] of [
            ['L2', 'L1'],
            ['R2', 'R1'],
        ] as const) {
            expect(centreX(outlineOf('ps', back)), back).toBeCloseTo(
                centreX(outlineOf('ps', front)),
                5,
            );
            for (const id of [back, front]) {
                const letter = PADS.ps.buttons
                    .find(x => x.id === id)
                    ?.shapes.find(x => x.kind === 'letter')?.attrs.x;
                expect(Number(letter), `${id}'s letter`).toBeCloseTo(
                    centreX(outlineOf('ps', id)),
                    1,
                );
            }
        }
    });
});

describe('PADREF-76: the PlayStation pad has Start and Select beside each other, level with Square', () => {
    it('one height, mirrored about the middle, closer to each other than one is wide', () => {
        const shapeOf = (id: string) => PADS.ps.buttons.find(b => b.id === id)?.shapes[0]?.attrs;
        const [square, select] = [shapeOf('Square'), shapeOf('select')];
        const [x, y, w, h] = [select?.x, select?.y, select?.width, select?.height].map(Number);
        const start = [...String(shapeOf('start')?.d).matchAll(/(\d+) (\d+)/g)].map(m => [
            Number(m[1]),
            Number(m[2]),
        ]);
        const xs = start.map(p => p[0] ?? NaN);
        const ys = start.map(p => p[1] ?? NaN);
        expect((y ?? NaN) + (h ?? NaN) / 2).toBe(square?.cy);
        expect((Math.min(...ys) + Math.max(...ys)) / 2).toBe(square?.cy);
        expect(200 - ((x ?? NaN) + (w ?? NaN))).toBe(Math.min(...xs) - 200);
        expect(Math.min(...xs) - ((x ?? NaN) + (w ?? NaN))).toBeLessThan(w ?? NaN);
    });
});

describe("PADREF-76: the Super Nintendo pad's Start and Select are where the real one has them", () => {
    it("level with each other, between Y's height and B's, Select on the left", () => {
        const at = (id: string) => {
            const b = PADS.snes.buttons.find(x => x.id === id);
            return [b?.x ?? NaN, b?.y ?? NaN] as const;
        };
        const [select, start] = [at('select'), at('start')];
        expect(select[1]).toBe(start[1]);
        expect(select[1]).toBeGreaterThan(at('Y')[1]);
        expect(select[1]).toBeLessThan(at('B')[1]);
        expect(at('dpad')[0]).toBeLessThan(select[0]);
        expect(select[0]).toBeLessThan(start[0]);
        expect(start[0]).toBeLessThan(at('Y')[0]);
    });
});
