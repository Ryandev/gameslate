import fs from 'node:fs';
import path from 'node:path';
import { PADS, PAD_IDS, padTapTargets, type PadHit, type PadId, type PadUse } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { labelName, padLabels } from './padLabels.js';
import { WIDE_MIN, padLayout, type Box, type Pt } from './padLayout.js';

/* The drawn pad held to its criteria on the pads' own data, with every button doing something
 * (the most lines and labels there can be). */

const use = (id: string): PadUse => ({
    entryId: 'e',
    entryTitle: 'E',
    label: id,
    detail: 'd',
    text: `Use of ${id}`,
    buttons: [id],
    with: [],
});
const everyButton = (pad: PadId) =>
    new Map(PADS[pad].buttons.map(b => [b.id, [use(b.id)]] as const));
const WIDTHS = { ipad: 700, ipadWide: 820, desktop: 1024, phone390: 390, phone360: 360 };
const layoutOf = (pad: PadId, width: number) =>
    padLayout(pad, padLabels(pad, everyButton(pad)), width);

const side = (p: Pt, q: Pt, r: Pt) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const segCross = (a: Pt, b: Pt, c: Pt, d: Pt) =>
    side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
const polyCross = (a: readonly Pt[], b: readonly Pt[]) =>
    a.slice(1).some((q, i) => b.slice(1).some((u, j) => segCross(a[i] ?? q, q, b[j] ?? u, u)));

/** whether a segment passes through a box, or comes within `r` of a point */
function segInBox(p: Pt, q: Pt, b: Box): boolean {
    const edges: [Pt, Pt][] = [
        [
            [b.x, b.y],
            [b.x + b.w, b.y],
        ],
        [
            [b.x + b.w, b.y],
            [b.x + b.w, b.y + b.h],
        ],
        [
            [b.x + b.w, b.y + b.h],
            [b.x, b.y + b.h],
        ],
        [
            [b.x, b.y + b.h],
            [b.x, b.y],
        ],
    ];
    const inside = (x: number, y: number) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
    return inside(...p) || inside(...q) || edges.some(([c, d]) => segCross(p, q, c, d));
}
const lineInBox = (line: readonly Pt[], b: Box) =>
    line.slice(1).some((q, i) => segInBox(line[i] ?? q, q, b));
const boxesOver = (a: Box, b: Box) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const distToSeg = (p: Pt, a: Pt, b: Pt) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t =
        dx || dy
            ? Math.max(
                  0,
                  Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)),
              )
            : 0;
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};

describe('PADREF-04: no line crosses another line or a button, no text lies over the drawing', () => {
    for (const pad of PAD_IDS) {
        it(`${pad}: at each width`, () => {
            for (const [name, width] of Object.entries(WIDTHS).filter(([, w]) => w >= WIDE_MIN)) {
                const l = layoutOf(pad, width);
                const at = `${pad} ${name}`;
                expect(l.mode, at).toBe('wide');
                l.labels.forEach((a, i) => {
                    for (const b of l.labels.slice(i + 1)) {
                        expect(polyCross(a.line, b.line), `${at}: ${a.key}/${b.key} cross`).toBe(
                            false,
                        );
                        expect(
                            boxesOver(a.box, b.box),
                            `${at}: ${a.key}/${b.key} labels overlap`,
                        ).toBe(false);
                        expect(
                            lineInBox(a.line, b.box),
                            `${at}: line ${a.key} over label ${b.key}`,
                        ).toBe(false);
                    }
                    /* the words are outside the drawing's box */
                    expect(
                        boxesOver(a.box, l.drawing),
                        `${at}: ${a.key} text over the drawing`,
                    ).toBe(false);
                    /* the line is not over its own words either: it ends at the box's edge */
                    expect(lineInBox(a.line, a.box), `${at}: line ${a.key} over its words`).toBe(
                        false,
                    );
                });
            }
        });

        it(`${pad}: a line passes no other button`, () => {
            const l = layoutOf(pad, WIDTHS.ipad);
            const [, vy = 0] = PADS[pad].viewBox.split(' ').map(Number);
            const to = (x: number, y: number): Pt => [
                l.origin[0] + x * l.scale,
                l.origin[1] + (y - vy) * l.scale,
            ];
            const labels = padLabels(pad, everyButton(pad));
            for (const place of l.labels) {
                const own = labels.find(x => x.key === place.key);
                for (const b of PADS[pad].buttons) {
                    if (own?.buttons.some(m => m.id === b.id)) continue;
                    /* a button's body: its tap area less a margin for the drawn shape's own room */
                    const h = b.hit;
                    const c = 'r' in h ? to(h.cx, h.cy) : to(h.x + h.w / 2, h.y + h.h / 2);
                    const r = ('r' in h ? h.r : Math.min(h.w, h.h) / 2) * l.scale * 0.5;
                    const hit = place.line
                        .slice(1)
                        .some((q, i) => distToSeg(c, place.line[i] ?? q, q) < r);
                    expect(hit, `${pad}: line ${place.key} passes ${b.id}`).toBe(false);
                }
            }
        });
    }
});

describe('PADREF-03: shoulder labels are above the pad, the D-pad is called D-pad', () => {
    it('puts every shoulder button label above the drawing, on every pad', () => {
        for (const pad of PAD_IDS) {
            const l = layoutOf(pad, WIDTHS.ipad);
            const tops = padLabels(pad, everyButton(pad)).filter(x => x.anchor.layer === 'behind');
            expect(tops.length, pad).toBeGreaterThanOrEqual(2);
            for (const t of tops) {
                const place = l.labels.find(x => x.key === t.key);
                expect(place?.side, `${pad} ${t.key}`).toBe('top');
                expect(
                    (place?.box.y ?? 0) + (place?.box.h ?? 0),
                    `${pad} ${t.key}`,
                ).toBeLessThanOrEqual(l.drawing.y);
            }
        }
        const dpad = padLabels('ps', everyButton('ps')).find(x => x.key === 'dpad');
        expect(dpad && labelName(dpad)).toBe('D-pad');
    });
});

describe('PADREF-05: tap areas are at least 44 px and the picture text at least 14 px', () => {
    const tapSize = (h: PadHit) => ('r' in h ? 2 * h.r : Math.min(h.w, h.h));

    it('every tap area is 44 px at each width, a 360 px phone included', () => {
        for (const pad of PAD_IDS)
            for (const [name, width] of Object.entries(WIDTHS)) {
                const l = layoutOf(pad, width);
                for (const t of l.taps)
                    expect(tapSize(t.area), `${pad} ${name} ${t.id}`).toBeGreaterThanOrEqual(
                        44 - 0.01,
                    );
            }
    });

    it('every label is 44 px tall', () => {
        for (const pad of PAD_IDS)
            for (const l of layoutOf(pad, WIDTHS.ipad).labels)
                expect(Math.min(l.box.w, l.box.h), `${pad} ${l.key}`).toBeGreaterThanOrEqual(44);
    });

    it('no rule in pad.css sets text under 14px', () => {
        const css = fs.readFileSync(path.resolve(import.meta.dirname, 'pad.css'), 'utf8');
        const sizes = [...css.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => Number(m[1]));
        expect(sizes.length).toBeGreaterThan(0);
        expect(sizes.filter(s => s < 14)).toEqual([]);
    });

    it('the tap areas of two targets do not overlap on a 360 px phone', () => {
        for (const pad of PAD_IDS) {
            const l = layoutOf(pad, 360);
            const ctr = (h: PadHit): Pt =>
                'r' in h ? [h.cx, h.cy] : [h.x + h.w / 2, h.y + h.h / 2];
            l.taps.forEach((a, i) => {
                for (const b of l.taps.slice(i + 1)) {
                    if (!('r' in a.area && 'r' in b.area)) continue;
                    const d = Math.hypot(
                        ...(([0, 1] as const).map(k => ctr(a.area)[k] - ctr(b.area)[k]) as [
                            number,
                            number,
                        ]),
                    );
                    expect(d, `${pad} ${a.id}/${b.id}`).toBeGreaterThanOrEqual(
                        a.area.r + b.area.r - 4,
                    );
                }
            });
        }
    });
});

describe('PADREF-01: a button with no use has no label, no line', () => {
    it('labels only the buttons that do something, and N64 C buttons share a line', () => {
        const only = new Map([
            ['cleft', [use('cleft')]],
            ['cright', [use('cright')]],
            ['A', [use('A')]],
        ]);
        const labels = padLabels('n64', only);
        expect(labels.map(l => [l.key, labelName(l), l.target])).toEqual([
            ['cleft', 'Left and right C', 'C'],
            ['A', 'A', 'A'],
        ]);
        expect(padTapTargets('n64', only).find(t => t.id === 'C')?.buttons).toHaveLength(4);
    });
});

describe('PADREF-29: wide from 696 px, narrow drawn alone at the whole width', () => {
    it('keeps 316 px of pad on a 360 px phone and places no label there', () => {
        for (const pad of PAD_IDS) {
            const phone = layoutOf(pad, 360);
            expect(phone.mode).toBe('narrow');
            expect(phone.labels).toEqual([]);
            expect(phone.drawing.w).toBeGreaterThanOrEqual(316);
            expect(layoutOf(pad, WIDE_MIN - 1).mode).toBe('narrow');
            const wide = layoutOf(pad, WIDE_MIN);
            expect(wide.mode).toBe('wide');
            expect(wide.drawing.w).toBeGreaterThanOrEqual(316 - 0.01);
        }
        expect(WIDE_MIN).toBe(696);
    });
});

describe('PADREF-11: the drawings are ours', () => {
    it('draws only button letters as text, and PlayStation shapes only on buttons', () => {
        for (const pad of PAD_IDS) {
            const shapes = [
                ...PADS[pad].decor,
                ...PADS[pad].buttons.flatMap(b => b.shapes),
                ...PADS[pad].groups.map(g => g.mark),
            ];
            for (const s of shapes.filter(x => x.tag === 'text'))
                expect(s.text, pad).toMatch(/^[A-Z][A-Z0-9]?$/);
            expect(
                PADS[pad].decor.filter(d => d.kind !== 'decor'),
                pad,
            ).toEqual([]);
        }
    });

    it('colours come from the app tokens, none from the maker', () => {
        const css = fs.readFileSync(path.resolve(import.meta.dirname, 'pad.css'), 'utf8');
        expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(
            /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i,
        );
    });
});
