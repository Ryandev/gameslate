import { PADS, guardNotNull, type PadHit, type PadId } from '@mabelguide/sdk';
import type { PadLabel } from './padLabels.js';

/*
 * Where everything on a drawn pad goes, in px (PADREF-01 to 05). Pure, so a test can hold it to
 * the criteria on the pads' own data. Wide (an iPad): the pad between two columns of labels, the
 * shoulder buttons' labels above it, a line from each button to its label. Narrow (a phone): the
 * pad alone, using the card's whole width; its list is below (PadPanel).
 */

export type Pt = readonly [number, number];
export interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** the least a tap area is, px (PADREF-05) */
export const TAP_MIN = 44;
/** the least a label's text is, px (PADREF-05) */
export const TEXT_MIN = 14;
export const SIDE_W = 190;
/** the width every pad's units are drawn in (its viewBox is 400 wide) */
export const PAD_UNITS = 400;
/** the gap between a label column and its line's end */
const COL_GAP = 28;
const LABEL_H = 88;
const STACK_GAP = 6;
const TOP_W = 132;
const TOP_H = 88;
const BOTTOM_H = 88;
const MAX_TIERS = 3;
/** narrowest card the labelled drawing is used on: the pad keeps 316 px (PADREF-20) */
export const WIDE_MIN = SIDE_W * 2 + 316;
const TEXT_MARGIN = 6;

export interface LabelPlace {
    key: string;
    box: Box;
    /** the line from the button to the label, button first */
    line: readonly Pt[];
    /** which way the text runs from the line's end */
    align: 'left' | 'right' | 'center';
    side: 'left' | 'right' | 'top' | 'bottom';
}

export interface TapPlace {
    /** a tap target's id */
    id: string;
    /** the area in px, padded to TAP_MIN where smaller: a circle, or a rectangle */
    area: PadHit;
}

export interface PadLayout {
    mode: 'wide' | 'narrow';
    width: number;
    height: number;
    scale: number;
    /** where the drawing's box starts, px */
    origin: Pt;
    /** the drawing's box, px */
    drawing: Box;
    labels: LabelPlace[];
    taps: TapPlace[];
}

interface Span {
    x: number;
    lo: number;
    hi: number;
}

function compatible(a: Span, b: Span, ta: number, tb: number): boolean {
    if (ta === tb) return a.hi + TEXT_MARGIN <= b.lo || b.hi + TEXT_MARGIN <= a.lo;
    const [high, low] = ta > tb ? [a, b] : [b, a];
    /* the higher label's line runs through the lower band: clear of that label's words */
    return high.x < low.lo - TEXT_MARGIN || high.x > low.hi + TEXT_MARGIN;
}

/** A band for each top label, lowest sum: labels that would share words go to another band. */
export function assignTiers(spans: readonly Span[]): number[] {
    let best: number[] | undefined;
    let bestCost = Infinity;
    const t: number[] = spans.map(() => 0);
    const ok = () =>
        spans.every((a, i) =>
            spans.every((b, j) => j <= i || compatible(a, b, t[i] ?? 0, t[j] ?? 0)),
        );
    const walk = (i: number) => {
        if (i === spans.length) {
            const cost = t.reduce((s, v) => s + v, 0);
            if (cost < bestCost && ok()) {
                best = [...t];
                bestCost = cost;
            }
            return;
        }
        for (let v = 0; v < MAX_TIERS; v++) {
            t[i] = v;
            walk(i + 1);
        }
    };
    walk(0);
    guardNotNull(best, 'the top labels fit no bands');
    return best;
}

function tapArea(h: PadHit, s: number, to: (p: Pt) => Pt): PadHit {
    if ('r' in h) {
        const [cx, cy] = to([h.cx, h.cy]);
        return { cx, cy, r: Math.max(h.r * s, TAP_MIN / 2) };
    }
    const [x, y] = to([h.x, h.y]);
    const [w, ht] = [h.w * s, h.h * s];
    const [pw, ph] = [Math.max(w, TAP_MIN), Math.max(ht, TAP_MIN)];
    return { x: x - (pw - w) / 2, y: y - (ph - ht) / 2, w: pw, h: ph };
}

/** Labels stacked down a column: each as near its line as it can be, none over another. */
function stack(wants: readonly { key: string; want: number }[], min: number) {
    const tops = new Map<string, number>();
    let next = min;
    for (const w of [...wants].sort((a, b) => a.want - b.want)) {
        const top = Math.max(w.want - LABEL_H / 2, next);
        tops.set(w.key, top);
        next = top + LABEL_H + STACK_GAP;
    }
    return { tops, bottom: next - STACK_GAP };
}

/** What the placing functions share: where the drawing's box is, and px for the pad's units. */
interface Frame {
    left: number;
    scale: number;
    drawW: number;
    drawH: number;
    topH: number;
    to: (p: Pt) => Pt;
}

const endOf = (l: PadLabel): Pt =>
    l.anchor.route[l.anchor.route.length - 1] ?? [l.anchor.x, l.anchor.y];
const startOf = (f: Frame, l: PadLabel) => f.to([l.anchor.x, l.anchor.y]);

function spanOf(f: Frame, l: PadLabel): Span {
    const x = f.to(endOf(l))[0];
    const a = l.anchor.align;
    if (a === 'right') return { x, lo: x - TOP_W, hi: x };
    return a === 'left' ? { x, lo: x, hi: x + TOP_W } : { x, lo: x - TOP_W / 2, hi: x + TOP_W / 2 };
}

/** The box of a label above or below the pad: its words run from the line the way `align` says. */
function bandBox(span: Span, align: LabelPlace['align'], y: number, h: number): Box {
    return {
        x: align === 'left' ? span.lo + TEXT_MARGIN : span.lo,
        y,
        w: align === 'center' ? TOP_W : TOP_W - TEXT_MARGIN,
        h,
    };
}

/** The shoulder labels, in the fewest bands above the pad where no line meets another's words. */
function placeTop(f: Frame, tops: readonly PadLabel[], tiers: readonly number[]): LabelPlace[] {
    return tops.map((l, i) => {
        const span = spanOf(f, l);
        const bottom = f.topH - (tiers[i] ?? 0) * TOP_H;
        const align = l.anchor.align ?? 'center';
        return {
            key: l.key,
            box: bandBox(span, align, bottom - TOP_H, TOP_H - 4),
            line: [startOf(f, l), [span.x, bottom - 3]],
            align,
            side: 'top',
        };
    });
}

/** The labels under the pad: the line runs on down out of the drawing's box. */
function placeBottom(f: Frame, bottoms: readonly PadLabel[]): LabelPlace[] {
    const belowY = f.topH + f.drawH;
    return bottoms.map(l => {
        const route = l.anchor.route.map(r => f.to(r));
        const last = route[route.length - 1] ?? startOf(f, l);
        const align = l.anchor.align ?? 'center';
        return {
            key: l.key,
            box: bandBox(spanOf(f, l), align, belowY + 6, BOTTOM_H - 6),
            line: [startOf(f, l), ...route, [last[0], belowY + 5]],
            align,
            side: 'bottom',
        };
    });
}

/** The labels in the two columns, each as near its line's end as the stack lets it be. */
function placeSide(f: Frame, side: 'left' | 'right', col: readonly PadLabel[]) {
    const { tops: ys, bottom } = stack(
        col.map(l => ({ key: l.key, want: f.to(endOf(l))[1] })),
        f.topH,
    );
    const boxW = f.left - COL_GAP;
    const boxX = side === 'left' ? 0 : f.left + f.drawW + COL_GAP;
    const innerX = side === 'left' ? boxW + 1 : boxX - 1;
    const places: LabelPlace[] = col.map(l => {
        const top = ys.get(l.key) ?? 0;
        return {
            key: l.key,
            box: { x: boxX, y: top, w: boxW, h: LABEL_H },
            line: [startOf(f, l), ...l.anchor.route.map(r => f.to(r)), [innerX, top + LABEL_H / 2]],
            align: side === 'left' ? 'right' : 'left',
            side,
        };
    });
    return { places, bottom };
}

/**
 * The drawing at `width` px. `labels` are the pad's labels (padLabels); a narrow drawing has
 * none placed. Throws where the top labels fit no bands (a pad's data, caught by its test).
 */
export function padLayout(pad: PadId, labels: readonly PadLabel[], width: number): PadLayout {
    const p = PADS[pad];
    const [, vy = 0, vw = PAD_UNITS, vh = 0] = p.viewBox.split(' ').map(Number);
    const wide = width >= WIDE_MIN;
    const drawW = Math.min(wide ? width - SIDE_W * 2 : width, vw);
    const scale = drawW / vw;
    const left = (width - drawW) / 2;
    const placed = wide ? labels : [];
    const on = (side: PadLabel['anchor']['side']) => placed.filter(l => l.anchor.side === side);
    /* the bands are worked out in px, so the frame is first without its top */
    const flat: Frame = {
        left,
        scale,
        drawW,
        drawH: vh * scale,
        topH: 0,
        to: ([x]) => [left + x * scale, 0],
    };
    const tiers = assignTiers(on('top').map(l => spanOf(flat, l)));
    const topH = tiers.length === 0 ? 0 : (Math.max(...tiers) + 1) * TOP_H;
    const f: Frame = { ...flat, topH, to: ([x, y]) => [left + x * scale, topH + (y - vy) * scale] };
    const sides = [placeSide(f, 'left', on('left')), placeSide(f, 'right', on('right'))];
    const taps = [
        ...p.buttons.filter(b => b.group === undefined).map(b => ({ id: b.id, hit: b.hit })),
        ...p.groups.map(g => ({ id: g.id, hit: g.hit })),
    ].map(t => ({ id: t.id, area: tapArea(t.hit, scale, f.to) }));
    return {
        mode: wide ? 'wide' : 'narrow',
        width,
        height: Math.max(
            topH + f.drawH + (on('bottom').length === 0 ? 0 : BOTTOM_H),
            ...sides.map(s => s.bottom),
        ),
        scale,
        origin: [left, topH],
        drawing: { x: left, y: topH, w: drawW, h: f.drawH },
        labels: [
            ...placeTop(f, on('top'), tiers),
            ...placeBottom(f, on('bottom')),
            ...sides.flatMap(s => s.places),
        ],
        taps,
    };
}

/**
 * The drawing's width for a card `card` px wide: the card's own width where it is wide enough for
 * the labelled drawing, else a little more (a phone's pad crosses the card's padding) but never
 * enough to turn a narrow card wide.
 */
export function figureWidth(card: number, bleed: number): number {
    return card >= WIDE_MIN ? card : Math.min(card + 2 * bleed, WIDE_MIN - 1);
}
