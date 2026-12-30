import fs from 'node:fs';
import path from 'node:path';
import {
    PADS,
    PAD_IDS,
    padTapTargets,
    type PadHit,
    type PadId,
    type PadUse,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { labelName, padLabels } from './padLabels.js';
import { WIDE_MIN, figureWidth, padLayout, type Box, type Pt } from './padLayout.js';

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
    needs: [],
    also: [],
});
const everyButton = (pad: PadId, only?: readonly string[]) =>
    new Map(
        PADS[pad].buttons
            .filter(b => only === undefined || only.includes(b.id))
            .map(b => [b.id, [use(b.id)]] as const),
    );
const WIDTHS = { ipad: 700, ipadWide: 820, desktop: 1024, phone390: 390, phone360: 360 };
const layoutOf = (pad: PadId, width: number, only?: readonly string[]) =>
    padLayout(pad, padLabels(pad, everyButton(pad, only)), width);

/** Several subsets of a pad's buttons: every one, the shoulders, each side, every other, each alone. */
function subsets(pad: PadId): [string, string[] | undefined][] {
    const bs = PADS[pad].buttons;
    const ids = (f: (b: (typeof bs)[number], i: number) => boolean) => bs.filter(f).map(b => b.id);
    return [
        ['all', undefined],
        ['shoulders', ids(b => b.side === 'top')],
        ['left', ids(b => b.side === 'left')],
        ['right', ids(b => b.side === 'right')],
        ['bottom', ids(b => b.side === 'bottom')],
        ['group', ids(b => b.group !== undefined)],
        ['even', ids((_, i) => i % 2 === 0)],
        ['odd', ids((_, i) => i % 2 === 1)],
        ...bs.map((b): [string, string[]] => [`only ${b.id}`, [b.id]]),
    ];
}

const side = (p: Pt, q: Pt, r: Pt) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const within = (p: Pt, a: Pt, b: Pt) =>
    Math.min(a[0], b[0]) <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= p[1] &&
    p[1] <= Math.max(a[1], b[1]);
/** whether two segments meet: crossing, touching, or lying along each other (collinear) */
function segCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
    const [o1, o2, o3, o4] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
    if (o1 !== o2 && o3 !== o4) return true;
    return (
        (o1 === 0 && within(c, a, b)) ||
        (o2 === 0 && within(d, a, b)) ||
        (o3 === 0 && within(a, c, d)) ||
        (o4 === 0 && within(b, c, d))
    );
}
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

/** What is wrong with a layout's lines and label boxes, every pair both ways. */
function clearProblems(l: ReturnType<typeof layoutOf>, at: string): string[] {
    const bad: string[] = [];
    l.labels.forEach((a, i) => {
        if (boxesOver(a.box, l.drawing)) bad.push(`${at}: ${a.key} text over the drawing`);
        if (lineInBox(a.line, a.box)) bad.push(`${at}: line ${a.key} over its words`);
        l.labels.forEach((b, j) => {
            if (i === j) return;
            if (j > i && polyCross(a.line, b.line)) bad.push(`${at}: ${a.key}/${b.key} cross`);
            if (j > i && boxesOver(a.box, b.box)) bad.push(`${at}: ${a.key}/${b.key} overlap`);
            if (lineInBox(a.line, b.box)) bad.push(`${at}: line ${a.key} over label ${b.key}`);
        });
    });
    return bad;
}

/** The room a button takes on the pad: a rectangle hit as itself, a round one as its drawn circle
 * (the biggest circle shape; a button drawn as a path has its hit's 0.6 radius). The tap area
 * around it may hold a neighbour's line: it is the drawn button no line may cross. */
function bodyOf(b: (typeof PADS)['n64']['buttons'][number]): PadHit {
    const h = b.hit;
    if (!('r' in h)) return h;
    const circles = b.shapes.filter(s => s.tag === 'circle').map(s => Number(s.attrs.r));
    return { ...h, r: circles.length > 0 ? Math.max(...circles) : h.r * 0.6 };
}

function lineHitsArea(line: readonly Pt[], h: PadHit, to: (x: number, y: number) => Pt, s: number) {
    if ('r' in h) {
        const c = to(h.cx, h.cy);
        return line.slice(1).some((q, i) => distToSeg(c, line[i] ?? q, q) < h.r * s);
    }
    const [x, y] = to(h.x, h.y);
    return lineInBox(line, { x, y, w: h.w * s, h: h.h * s });
}

describe('PADREF-04: no line crosses another line or a button, no text lies over the drawing', () => {
    it('catches lines along each other, not only crossing', () => {
        expect(segCross([0, 0], [10, 0], [5, 0], [15, 0])).toBe(true);
        expect(segCross([0, 0], [10, 0], [11, 0], [15, 0])).toBe(false);
        expect(segCross([0, 0], [10, 10], [0, 10], [10, 0])).toBe(true);
    });

    for (const pad of PAD_IDS) {
        it(`${pad}: at each wide width, whole and in subsets`, () => {
            for (const [name, width] of Object.entries(WIDTHS).filter(([, w]) => w >= WIDE_MIN))
                for (const [sub, only] of subsets(pad)) {
                    const l = layoutOf(pad, width, only);
                    expect(l.mode).toBe('wide');
                    expect(clearProblems(l, `${pad} ${name} ${sub}`)).toEqual([]);
                }
        });

        it(`${pad}: a line passes no other button's tap area, whole and in subsets`, () => {
            const [, vy = 0] = PADS[pad].viewBox.split(' ').map(Number);
            for (const [sub, only] of subsets(pad)) {
                const l = layoutOf(pad, WIDTHS.ipad, only);
                const to = (x: number, y: number): Pt => [
                    l.origin[0] + x * l.scale,
                    l.origin[1] + (y - vy) * l.scale,
                ];
                const labels = padLabels(pad, everyButton(pad, only));
                for (const place of l.labels) {
                    const own = labels.find(x => x.key === place.key);
                    for (const b of PADS[pad].buttons) {
                        /* the label's own buttons, and any whose line ends where its does */
                        const end = (x: typeof b) =>
                            `${x.side}${JSON.stringify(x.route[x.route.length - 1])}`;
                        if (own && end(own.anchor) === end(b)) continue;
                        expect(
                            lineHitsArea(place.line, bodyOf(b), to, l.scale),
                            `${pad} ${sub}: line ${place.key} passes ${b.id}`,
                        ).toBe(false);
                    }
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

    it('the tap areas of two targets, round or square, do not overlap on a 360 px phone or an iPad', () => {
        const rectOf = (h: PadHit): Box =>
            'r' in h ? { x: h.cx - h.r, y: h.cy - h.r, w: 2 * h.r, h: 2 * h.r } : h;
        /* how far two areas lie over each other: positive is an overlap */
        const overlap = (a: PadHit, b: PadHit): number => {
            if ('r' in a && 'r' in b) return a.r + b.r - Math.hypot(a.cx - b.cx, a.cy - b.cy);
            if ('r' in a || 'r' in b) {
                const [c, q] = 'r' in a ? [a, rectOf(b)] : [b, rectOf(a)];
                if (!('r' in c)) return 0;
                const x = Math.max(q.x, Math.min(c.cx, q.x + q.w));
                const y = Math.max(q.y, Math.min(c.cy, q.y + q.h));
                return c.r - Math.hypot(c.cx - x, c.cy - y);
            }
            return Math.min(
                Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
                Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y),
            );
        };
        for (const pad of PAD_IDS)
            for (const width of [360, WIDTHS.ipad]) {
                const l = layoutOf(pad, width);
                l.taps.forEach((a, i) => {
                    for (const b of l.taps.slice(i + 1))
                        expect(
                            overlap(a.area, b.area),
                            `${pad} ${width} ${a.id}/${b.id}`,
                        ).toBeLessThanOrEqual(4);
                });
            }
    });

    it('PADREF-02: the faded and lit label inks keep 4.5:1 on the card (the default tokens)', () => {
        const css = fs.readFileSync(path.resolve(import.meta.dirname, '../styles.css'), 'utf8');
        const token = (n: string) =>
            new RegExp(`--${n}:\\s*(#[0-9a-f]{6})`, 'i').exec(css)?.[1] ?? '';
        const mix = (hex: string) =>
            '#' +
            [1, 3, 5]
                .map(i => Math.round(0.7 * parseInt(hex.slice(i, i + 2), 16) + 0.3 * 255))
                .map(v => v.toString(16).padStart(2, '0'))
                .join('');
        const ratio = (fg: string, bg: string) => {
            const lum = (h: string) => {
                const [r = 0, g = 0, b = 0] = [1, 3, 5].map(i => {
                    const v = parseInt(h.slice(i, i + 2), 16) / 255;
                    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
                });
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const [hi, lo] = [Math.max(lum(fg), lum(bg)), Math.min(lum(fg), lum(bg))];
            return (hi + 0.05) / (lo + 0.05);
        };
        const surface = token('surface');
        expect(surface).not.toBe('');
        expect(ratio(token('muted'), surface)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(mix(token('accent')), surface)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(token('ink'), surface)).toBeGreaterThanOrEqual(4.5);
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

describe('PADREF-29: the drawing never turns wide inside a narrow card', () => {
    it('a card of 672 to 695 px stays narrow and crosses the padding by 24 px at most', () => {
        for (let card = 672; card < WIDE_MIN; card++) {
            const w = figureWidth(card, 12);
            expect(w, `${card}`).toBeLessThanOrEqual(card + 24);
            for (const pad of PAD_IDS)
                expect(layoutOf(pad, w).mode, `${pad} ${card}`).toBe('narrow');
        }
    });

    it('a wide card gets its own width, a phone one 24 px more', () => {
        expect(figureWidth(WIDE_MIN, 12)).toBe(WIDE_MIN);
        expect(figureWidth(900, 12)).toBe(900);
        expect(figureWidth(336, 12)).toBe(360);
    });
});

describe('PADREF-84: a label line ends at its words', () => {
    for (const pad of PAD_IDS) {
        it(`${pad}: each line's last point is within 2 units of its box, on the side it runs to`, () => {
            const l = layoutOf(pad, WIDTHS.ipad);
            expect(l.labels.length).toBeGreaterThan(0);
            for (const place of l.labels) {
                const [x = 0, y = 0] = place.line[place.line.length - 1] ?? [];
                const { box } = place;
                const along =
                    place.side === 'left' || place.side === 'right'
                        ? Math.max(box.x - x, 0, x - (box.x + box.w))
                        : Math.max(box.y - y, 0, y - (box.y + box.h));
                expect(along, `${pad} ${place.key}`).toBeLessThanOrEqual(2);
            }
        });
    }
});
