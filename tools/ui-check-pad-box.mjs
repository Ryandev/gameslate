/*
 * What the pad's open box is measured for (PADREF-48): its chips and words at 14 px and 4.5:1, kept
 * on the screen, a hidden relic never printed as its id. `measureBox` runs in the page; the rest is
 * plain. Apart from ui-check-pad-phone.mjs so a test can read it.
 */
import { contrast } from './css-colour.mjs';

const TEXT_MIN = 14;
const INK = 4.5;

/** Runs in the page: what the open box says and how it is drawn. */
export function measureBox() {
    const box = document.querySelector('.pad-box');
    if (!box) return null;
    const backdrop = el => {
        for (let n = el; n; n = n.parentElement) {
            const c = window.getComputedStyle(n).backgroundColor;
            /* a tint (alpha under 1) is no card: the colour behind it is the card's */
            const alpha =
                /^rgba\(.*,\s*([\d.]+)\)$/.exec(c)?.[1] ?? /\/\s*([\d.]+)\)$/.exec(c)?.[1];
            if (c && c !== 'transparent' && (alpha === undefined || Number(alpha) >= 0.99))
                return c;
        }
        return 'rgb(0, 0, 0)';
    };
    const ink = el => ({
        px: parseFloat(window.getComputedStyle(el).fontSize),
        fg: window.getComputedStyle(el).color,
        bg: backdrop(el),
    });
    const at = box.getBoundingClientRect();
    return {
        chips: [...box.querySelectorAll('.pad-chip')].map(c => ({
            text: c.textContent,
            ...ink(c),
        })),
        words: [...box.querySelectorAll('.pad-use-when, .pad-use-text, .pad-use-detail')].map(ink),
        arrows: box.querySelectorAll('.oca-note').length,
        /* the left column stays in its column: nothing runs under the move's words (PADREF-63) */
        columns: [...box.querySelectorAll('.pad-use')].map(u => {
            const left = u.querySelector('.pad-use-when').getBoundingClientRect();
            const right = u.querySelector('.pad-use-what').getBoundingClientRect();
            const cell = u.querySelector('.pad-use-when');
            return {
                name: u.querySelector('.pad-use-text')?.textContent ?? '',
                gap: right.left - left.right,
                spills: cell.scrollWidth > cell.clientWidth + 1,
                over: [...cell.querySelectorAll('.oca-note, .pad-glyph')].some(el => {
                    const r = el.getBoundingClientRect();
                    /* stacked above the words, the cell may take the whole width */
                    return (
                        r.right > right.left + 0.5 && r.top < right.bottom && r.bottom > right.top
                    );
                }),
            };
        }),
        /* the left column: pictures and a caption, never a button's name (PADREF-56) */
        /* the words only: a button's own letter is part of its picture */
        cells: [...box.querySelectorAll('.pad-use-when')].map(c => {
            const words = c.cloneNode(true);
            for (const svg of words.querySelectorAll('svg')) svg.remove();
            return words.textContent;
        }),
        /* the shoulders: L2 and R2 under L1 and R1, opaque, their bottom edge unstroked (PADREF-59) */
        shoulders: ['L2', 'R2', 'L1', 'R1'].map(id => {
            const g = document.querySelector(`.pad-svg [data-button="${id}"]`);
            const own = sel => (g ? window.getComputedStyle(g.querySelector(sel)) : null);
            return {
                id,
                index: g ? [...g.parentElement.children].indexOf(g) : -1,
                opacity: g ? Number(window.getComputedStyle(g).opacity) : 1,
                edgeFill: own('.is-edge')?.fill,
                fillStroke: own('.is-fill')?.stroke,
            };
        }),
        right: at.right,
        viewport: window.innerWidth,
        scrolls: document.documentElement.scrollWidth > window.innerWidth + 1,
        html: document.body.innerHTML,
    };
}

/** Runs in the page: where the icons of each use fall, line by line. */
export function measureLines() {
    return [...document.querySelectorAll('.pad-box .pad-use-pictures')].map(p => {
        const icons = [...p.querySelectorAll('.oca-note, .pad-glyph, .pad-plus')];
        const rows = new Map();
        for (const el of icons) {
            const r = el.getBoundingClientRect();
            const top = Math.round((r.top + r.bottom) / 2 / 10);
            rows.set(top, [...(rows.get(top) ?? []), el]);
        }
        const lines = [...rows.values()];
        return {
            name: p.closest('.pad-use').querySelector('.pad-use-text')?.textContent ?? '',
            long: p.closest('.pad-use').classList.contains('has-motion'),
            alone: lines.filter(l => l.length === 1).length,
            count: icons.length,
            plusFirst: lines.some(l => l[0].classList.contains('pad-plus')),
            plusLast: lines.some(l => l[l.length - 1].classList.contains('pad-plus')),
        };
    });
}

/** A long motion with an icon alone on a line, or a line that starts with "+" (PADREF-68/69). */
export function linesProblems(lines) {
    return lines
        .filter(l => (l.long && l.alone > 0 && l.count > 1) || l.plusFirst || l.plusLast)
        .map(l => `"${l.name}": ${lineFault(l)}`);
}

/* what is wrong with one label's lines */
function lineFault(line) {
    if (line.plusFirst) return 'a line starts with "+"';
    return line.plusLast ? 'a line ends with "+"' : 'an icon is alone on its line';
}

/** Runs in the page: how each label on the pad looks, tapped or not (PADREF-72, PADREF-73). */
export function measureLabels() {
    const clear = c => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
    return [...document.querySelectorAll('.pad-label')].map(l => {
        const use = l.querySelector('.pad-label-text');
        const more = l.querySelector('.pad-label-more');
        const words = l.querySelector('.pad-label-words');
        const outer = window.getComputedStyle(l);
        const inner = words ? window.getComputedStyle(words) : null;
        return {
            lit: l.classList.contains('is-lit'),
            weight: use ? Number(window.getComputedStyle(use).fontWeight) : 0,
            pill: more ? !clear(window.getComputedStyle(more).backgroundColor) : true,
            outerFrame: !clear(outer.borderTopColor) && parseFloat(outer.borderTopWidth) > 0,
            innerFrame: inner
                ? !clear(inner.borderTopColor) && parseFloat(inner.borderTopWidth) > 0
                : false,
        };
    });
}

/** A label that looks switched off, or a frame wider than the words it is round. */
export function labelProblems(labels) {
    const out = [];
    if (labels.some(l => l.weight < 600)) out.push('a label has lost its bold use');
    if (labels.some(l => !l.pill)) out.push('a "+N more" has lost its pill');
    if (labels.some(l => l.lit && l.outerFrame))
        out.push("a tapped label's frame is its whole box, not its words");
    if (labels.some(l => l.lit && !l.innerFrame))
        out.push('a tapped label has no frame round its words');
    return out;
}

/** Runs in the page: is the open box's end on the screen, or its top where it was (taller box)? */
export function boxInView() {
    const r = document.querySelector('.pad-box')?.getBoundingClientRect();
    if (!r) return true;
    return r.bottom <= window.innerHeight + 0.5 || (r.height > window.innerHeight && r.top >= -0.5);
}

/** A PlayStation pad (it has an L3) whose Start and Select were not both measured: the check
 * would otherwise pass on a renamed class or button id having measured nothing (PADREF-76). */
export function centreCountProblems(isPlayStation, centres) {
    return isPlayStation && centres.length < 2
        ? [`only ${centres.length} of Start and Select measured on a PlayStation pad, wanted 2`]
        : [];
}

/**
 * Runs in the page: where Start and Select sit against the controller's middle band. The band is
 * the body's fill at the button's own x, from its first filled point down to the end of that run,
 * found with isPointInFill (not a number written down), in screen pixels (PADREF-76). On a pad with
 * a Square (the PlayStation's) they are measured against that button's centre instead.
 */
export function measureCentres() {
    const svg = document.querySelector('.pad-board .pad-svg');
    const body = svg?.querySelector('.pad-body');
    if (!svg || !body) return [];
    /* the body and the buttons are in a scaled group inside the svg: that group's own scale */
    const scale = body.getScreenCTM()?.d ?? 1;
    const at = (x, y) => {
        const pt = svg.createSVGPoint();
        pt.x = x;
        pt.y = y;
        return body.isPointInFill(pt);
    };
    const box = body.getBBox();
    /* a pad with one such button (an N64's Start) has no pair to line up */
    if (!svg.querySelector('[data-button="select"]')) return [];
    /* the Super Nintendo's (a Select beside a Y): at their true place, held by pad-shapes.test.ts */
    if (svg.querySelector('[data-button="Y"]')) return [];
    const square = svg.querySelector('[data-button="Square"] .pad-k-outline')?.getBBox();
    return ['select', 'start'].flatMap(id => {
        const el = svg.querySelector(`[data-button="${id}"] .pad-k-outline`);
        if (!el) return [];
        const b = el.getBBox();
        const x = b.x + b.width / 2;
        if (square) {
            const off = (square.y + square.height / 2 - (b.y + b.height / 2)) * scale;
            return [{ id, off, against: 'Square' }];
        }
        let top = box.y;
        while (top < box.y + box.height && !at(x, top)) top += 0.25;
        let end = top;
        while (end < box.y + box.height && at(x, end)) end += 0.25;
        return [{ id, off: ((top + end) / 2 - (b.y + b.height / 2)) * scale }];
    });
}

/** Start or Select more than a pixel off Square, or the middle of the band between the sides. */
export function centreProblems(centres) {
    return centres
        .filter(c => Math.abs(c.off) > 1)
        .map(
            c =>
                `${c.id} is ${Math.abs(c.off).toFixed(1)} px ${c.off > 0 ? 'above' : 'below'} ${c.against ?? "the middle of the controller's centre"}`,
        );
}

/**
 * Runs in the page: how far each label's line ends from the words it leads to (PADREF-84). The
 * line's last point and the nearest edge of the label's words panel, in screen pixels.
 */
export function measureLineEnds() {
    const svg = document.querySelector('.pad-board .pad-svg');
    if (!svg) return [];
    const ctm = svg.getScreenCTM();
    return [...svg.querySelectorAll('.pad-line[data-line]')].flatMap(line => {
        const key = line.getAttribute('data-line');
        const words = document.querySelector(`.pad-label[data-label="${key}"] .pad-label-words`);
        if (!words || !ctm) return [];
        const pts = line.points;
        const last = pts.getItem(pts.numberOfItems - 1);
        const before = pts.getItem(pts.numberOfItems - 2);
        const x = last.x * ctm.a + ctm.e;
        const y = last.y * ctm.d + ctm.f;
        const r = words.getBoundingClientRect();
        const dx = Math.max(r.left - x, 0, x - r.right);
        const dy = Math.max(r.top - y, 0, y - r.bottom);
        /* the gap along the way the line runs: words beside a vertical line keep a margin from it */
        const vertical = Math.abs(last.x - before.x) < Math.abs(last.y - before.y);
        return [{ key, gap: vertical ? dy : dx }];
    });
}

/** A line that ends more than 4 px from its words (the iPad's lines stopped short). */
export function lineEndProblems(ends) {
    return ends
        .filter(e => e.gap > 4)
        .map(e => `the line to "${e.key}" ends ${e.gap.toFixed(0)} px short of its words`);
}

/** What is wrong with the box: chips and words under 14 px or 4.5:1, off the screen, a leak. */
export function boxProblems(m) {
    const problems = [];
    for (const t of [...m.chips, ...m.words]) {
        if (t.px < TEXT_MIN - 0.01) problems.push(`box text of ${t.px.toFixed(1)} px (under 14)`);
        const c = contrast(t.fg, t.bg);
        if (c < INK) problems.push(`box text at ${c.toFixed(2)}:1 (under ${INK})`);
    }
    if (m.right > m.viewport + 0.5) problems.push('the box runs off the screen');
    if (m.scrolls) problems.push('the page scrolls sideways');
    for (const c of m.cells)
        if (/Cross|Circle|Square|Triangle|D-pad|L1|R1/i.test(c.replace(/[+/]/g, '')))
            problems.push(`a button's name in words in the box: "${c}"`);
    problems.push(...shoulderProblems(m.shoulders));
    for (const c of m.columns)
        if (c.over || c.spills)
            problems.push(`the left column of "${c.name}" runs under its words`);
    if (/>wolf</.test(m.html)) problems.push('a hidden relic is printed as its id');
    return problems;
}

/** Runs in the page: each row glyph's drawn shapes against the frame it is drawn in. */
export function measureGlyphs() {
    return [...document.querySelectorAll('.pad-row-glyph .pad-glyph')].map(svg => {
        const vb = svg.viewBox.baseVal;
        const b = svg.getBBox();
        const box = el => {
            const r = el?.getBBox();
            return r ? [r.x, r.y, r.width, r.height] : null;
        };
        return {
            vb: [vb.x, vb.y, vb.width, vb.height],
            bb: [b.x, b.y, b.width, b.height],
            letter: box(svg.querySelector('.pad-k-letter')),
            outline: box(svg.querySelector('.pad-k-outline')),
            /* a shoulder's shape is a path with a letter in it; its letter's own middle (PADREF-89) */
            shoulder: Boolean(svg.querySelector('path.pad-k-outline ~ .pad-k-letter')),
            capitals: (() => {
                const t = svg.querySelector('.pad-k-letter');
                if (!t) return null;
                const ctx = document.createElement('canvas').getContext('2d');
                const st = window.getComputedStyle(t);
                ctx.font = `${st.fontWeight} 100px ${st.fontFamily}`;
                const m = ctx.measureText(t.textContent);
                const tall = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 100;
                return Number(t.getAttribute('y')) - (tall * parseFloat(st.fontSize)) / 2;
            })(),
        };
    });
}

/** A glyph cut off: its shapes reach outside its frame (a shoulder button's, 2026-12-25). */
export function glyphProblems(glyphs) {
    return glyphs.flatMap(({ vb, bb, letter, outline, shoulder, capitals }, i) =>
        (shoulder && offMiddle(letter, outline, capitals)
            ? [`the letter in row ${i + 1}'s shoulder button is not in the middle of its shape`]
            : []
        ).concat(
            (letter && outline && !inside(letter, outline)
                ? [`the letter in row ${i + 1}'s picture sticks out of its outline`]
                : []
            ).concat(
                bb[0] < vb[0] - 0.5 ||
                    bb[1] < vb[1] - 0.5 ||
                    bb[0] + bb[2] > vb[0] + vb[2] + 0.5 ||
                    bb[1] + bb[3] > vb[1] + vb[3] + 0.5
                    ? [`the picture in row ${i + 1} is cut off`]
                    : [],
            ),
        ),
    );
}

/** A letter's middle more than a unit and a half from its outline's, across or down (PADREF-89). */
const offMiddle = (letter, outline, capitals) =>
    Math.abs(letter[0] + letter[2] / 2 - (outline[0] + outline[2] / 2)) > 1.5 ||
    Math.abs(capitals - (outline[1] + outline[3] / 2)) > 1.5;

/** Whether box `a` lies inside box `b` ([x, y, w, h]), within half a unit. */
const inside = (a, b) =>
    a[0] >= b[0] - 0.5 &&
    a[1] >= b[1] - 0.5 &&
    a[0] + a[2] <= b[0] + b[2] + 0.5 &&
    a[1] + a[3] <= b[1] + b[3] + 0.5;

/** The shoulders as drawn: the second row first (behind), every one opaque, the edge not stroked. */
export function shoulderProblems(shoulders) {
    const at = id => shoulders.find(s => s.id === id);
    const problems = [];
    for (const [back, front] of [
        ['L2', 'L1'],
        ['R2', 'R1'],
    ])
        if (at(back)?.index >= 0 && at(front)?.index >= 0 && at(back).index >= at(front).index)
            problems.push(`${back} is drawn over ${front}, not behind it`);
    for (const s of shoulders) {
        if (s.index >= 0 && s.opacity < 1) problems.push(`${s.id} is see-through (${s.opacity})`);
        if (s.edgeFill !== undefined && s.edgeFill !== 'none')
            problems.push(`${s.id}'s edge is filled`);
        if (s.fillStroke !== undefined && s.fillStroke !== 'none')
            problems.push(`${s.id}'s bottom edge is stroked`);
    }
    return problems;
}
