/*
 * Ref's pad, drawn, at iPad landscape and at 360 px, in Chrome and WebKit (PADREF-04, PADREF-05):
 * no line crosses another line, no label lies over the drawing or another line, tap areas are 44 px
 * and the picture's text 14 px, and the labels that fade while one is tapped keep 4.5:1. A game
 * whose Ref names no pad has none to measure and passes (PADREF-18); the demo games' packs are
 * pinned, so the run measures the first pack that draws one.
 */

import { contrast } from './css-colour.mjs';
import { IPAD_LANDSCAPE } from './ui-check-slots.mjs';
import { openPanel } from './ui-check-nav.mjs';

const TAP_MIN = 44;
const TEXT_MIN = 14;
const TEXT_CONTRAST = 4.5;
const SIZES = [
    ['iPad', IPAD_LANDSCAPE],
    ['360 px phone', { width: 360, height: 800 }],
];

const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const within = (p, a, b) =>
    Math.min(a[0], b[0]) <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= p[1] &&
    p[1] <= Math.max(a[1], b[1]);
/* whether two segments meet: crossing, touching, or lying along each other */
function segCross(a, b, c, d) {
    const [o1, o2, o3, o4] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
    if (o1 !== o2 && o3 !== o4) return true;
    return (
        (o1 === 0 && within(c, a, b)) ||
        (o2 === 0 && within(d, a, b)) ||
        (o3 === 0 && within(a, c, d)) ||
        (o4 === 0 && within(b, c, d))
    );
}
const polyCross = (a, b) =>
    a.slice(1).some((q, i) => b.slice(1).some((u, j) => segCross(a[i], q, b[j], u)));
const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function lineInBox(line, b) {
    const inside = ([x, y]) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
    const edges = [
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
    return line
        .slice(1)
        .some(
            (q, i) =>
                inside(line[i]) || inside(q) || edges.some(([c, d]) => segCross(line[i], q, c, d)),
        );
}

/** What is wrong with the lines: two along each other, one over a label or through a button. */
function lineProblems(m) {
    const problems = [];
    m.lines.forEach((a, i) => {
        for (const b of m.lines.slice(i + 1))
            if (polyCross(a.points, b.points)) problems.push(`lines ${a.key} and ${b.key} cross`);
        for (const l of m.labelBoxes)
            if (l.key !== a.key && lineInBox(a.points, l.box))
                problems.push(`line ${a.key} lies over label ${l.key}`);
        const [x, y] = a.points[0];
        for (const b of m.buttons ?? []) {
            /* the line's own button holds its start */
            const own =
                x >= b.box.x && x <= b.box.x + b.box.w && y >= b.box.y && y <= b.box.y + b.box.h;
            if (!own && lineInBox(a.points, b.box))
                problems.push(`line ${a.key} crosses button ${b.key}`);
        }
    });
    return problems;
}

/** The least contrast of `fg` on a background, or on each stop of a gradient one. */
const worst = (fg, bg) => Math.min(...[bg].flat().map(b => contrast(fg, b)));

/** What is wrong with the sizes and inks: taps under 44 px, text under 14 px, labels under 4.5:1. */
function sizeProblems(m) {
    const problems = [];
    for (const [what, boxes] of [
        ['label', m.labels],
        ['row', m.rows],
        ['tap area', m.taps],
    ])
        for (const b of boxes)
            if (Math.min(b.w, b.h) < TAP_MIN - 0.5)
                problems.push(
                    `a ${what} is ${Math.round(Math.min(b.w, b.h))} px (under ${TAP_MIN})`,
                );
    for (const t of m.text)
        if (t < TEXT_MIN - 0.01) problems.push(`text of ${t.toFixed(1)} px (under ${TEXT_MIN})`);
    for (const [what, pair] of [
        ['faded', m.faded],
        ['lit', m.lit],
        ...[...(m.inks ?? []), ...(m.letters ?? [])].map(ink => [ink.what, ink]),
    ]) {
        const c = pair ? worst(pair.fg, pair.bg) : TEXT_CONTRAST;
        if (c < TEXT_CONTRAST)
            problems.push(`${what} text is ${c.toFixed(2)}:1 (under ${TEXT_CONTRAST})`);
    }
    return problems;
}

/**
 * What is wrong with one measured pad: `{ drawing, labels, rows, taps, lines: {key, points}[],
 * labelBoxes: {key, box}[], buttons: {key, box}[], text: number[] (px), faded, lit: {fg, bg} | null }`,
 * boxes as {x, y, w, h}.
 */
export function padPageProblems(m) {
    return [
        ...m.labelBoxes
            .filter(l => over(l.box, m.drawing))
            .map(l => `label ${l.key} lies over the drawing`),
        ...lineProblems(m),
        ...sizeProblems(m),
    ];
}

/** Measured in the page: the first pad, as padPageProblems takes it; null where none is drawn. */
export function measurePad(index) {
    const board = document.querySelectorAll('.pad-board')[index];
    if (!board) return null;
    const box = el => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const svg = board.querySelector('.pad-svg');
    const at = svg.getBoundingClientRect();
    const px = el => parseFloat(window.getComputedStyle(el).fontSize);
    const words = [
        ...board.querySelectorAll('.pad-label, .pad-label *, .pad-row, .pad-row *, .pad-box *'),
    ];
    const faded = board.querySelector('.pad-label.is-faded, .pad-row.is-faded');
    const lit = board.querySelector(
        '.pad-label.is-lit .pad-label-name, .pad-row.is-lit .pad-label-name',
    );
    /* the colours behind an element: the first solid one, or a gradient page's stops (the worst
     * of them is measured); a tint (alpha under 1) is no card, the colour behind it is */
    const backdrop = el => {
        for (let n = el; n; n = n.parentElement) {
            const st = window.getComputedStyle(n);
            const stops = st.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g);
            if (stops) return stops;
            const c = st.backgroundColor;
            const alpha =
                /^rgba\(.*,\s*([\d.]+)\)$/.exec(c)?.[1] ?? /\/\s*([\d.]+)\)$/.exec(c)?.[1];
            if (c && c !== 'transparent' && (alpha === undefined || Number(alpha) >= 0.99))
                return [c];
        }
        return ['rgb(0, 0, 0)'];
    };
    return {
        drawing: box(svg.querySelector(':scope > g')),
        labels: [...board.querySelectorAll('.pad-label')].map(box),
        rows: [...board.querySelectorAll('.pad-row')].map(box),
        taps: [...board.querySelectorAll('.pad-tap')].map(box),
        labelBoxes: [...board.querySelectorAll('.pad-label')].map(l => ({
            key: l.dataset.label,
            box: box(l),
        })),
        lines: [...svg.querySelectorAll('.pad-line')].map(l => ({
            key: l.dataset.line,
            points: l
                .getAttribute('points')
                .split(' ')
                .map(p => p.split(',').map((v, i) => Number(v) + (i === 0 ? at.x : at.y))),
        })),
        text: [
            ...words.filter(w => w.textContent?.trim()).map(px),
            ...[...svg.querySelectorAll('text')].map(
                t => Number(t.getAttribute('font-size')) * t.getScreenCTM().a,
            ),
        ],
        buttons: [...svg.querySelectorAll('[data-button]')].map(b => ({
            key: b.dataset.button,
            box: box(b),
        })),
        inks: [...board.querySelectorAll('.pad-label-name, .pad-label-text, .pad-label-more')].map(
            el => ({
                what: el.className,
                fg: window.getComputedStyle(el).color,
                bg: backdrop(el),
            }),
        ),
        /* a letter drawn on a button is read against the button's own fill, not the page */
        letters: [...svg.querySelectorAll('.pad-k-letter')].map(t => {
            const fills = [...t.parentElement.querySelectorAll('.pad-k-outline, .pad-k-inner')]
                .map(e => window.getComputedStyle(e).fill)
                .filter(f => f !== 'none');
            const body = window.getComputedStyle(svg.querySelector('.pad-body')).fill;
            return {
                what: `letter ${t.textContent}`,
                fg: window.getComputedStyle(t).fill,
                bg: fills[0] ?? body,
            };
        }),
        faded: faded ? { fg: window.getComputedStyle(faded).color, bg: backdrop(faded) } : null,
        /* the lit label's own tint is under 16% of the accent: measured on the card behind it */
        lit: lit
            ? { fg: window.getComputedStyle(lit).color, bg: backdrop(lit.parentElement) }
            : null,
    };
}

/* the games whose pages drew a pad at least once this run */
const seenIn = new Set();

/**
 * The run's failures for a game whose pack names a pad and never drew one (a run over some games
 * is excused): checkPad does nothing where no pad is drawn, so this is what makes it count.
 */
export function padUnseen(onlyGames, seen, wanted) {
    if (onlyGames) return [];
    return wanted
        .filter(game => !seen.has(game))
        .map(game => `ui-check-pad never saw a pad in ${game}, whose pack names one`);
}

/* The demo games whose packs name a pad. None yet: the packs are pinned (tools/demo-plugin) and the
 * plugin repos add `pad` after #537 ships, so nothing measures a pad until one is listed here. */
export const PAD_DEMO_GAMES = [];

/** The run's failures for the games in PAD_DEMO_GAMES that never showed a pad. */
export function padMissed(onlyGames) {
    if (PAD_DEMO_GAMES.length === 0)
        console.log(
            'ui-check-pad: no demo pack names a pad yet, so no drawn pad was measured (Thinkpad TODO, #537)',
        );
    return padUnseen(onlyGames, seenIn, PAD_DEMO_GAMES);
}

/** One pad: each label or row tapped in turn, the page measured with its box open. */
async function checkBoard(page, i, { game, engine, size, expect }) {
    const board = page.locator('.pad-board').nth(i);
    const taps = board.locator('.pad-label, .pad-row');
    const n = await taps.count();
    expect(game, n > 0, `${engine} ${size}: pad ${i + 1} has no label to tap`);
    for (let t = 0; t < n; t++) {
        /* one tapped: the box is open and the others are faded (PADREF-02) */
        await taps.nth(t).click();
        const open = await board.locator('.pad-box').count();
        expect(game, open === 1, `${engine} ${size}: pad ${i + 1} tap ${t + 1}: no box`);
        /* at 360 px no line is drawn: crossing is not measured there, only text and taps */
        const m = await page.evaluate(measurePad, i);
        for (const p of padPageProblems(m))
            expect(game, false, `${engine} ${size} pad ${i + 1}: ${p}`);
    }
}

/** Every pad on the Ref page, at each size. */
export async function checkPad({ browser, engine, game, url, ready, expect }) {
    for (const [size, viewport] of SIZES) {
        const ctx = await browser.newContext({ viewport });
        try {
            const page = await ctx.newPage();
            await page.goto(url);
            await ready(page);
            await openPanel(page, 'Ref');
            const heads = page.locator('.ref-acc-head[aria-expanded="false"]');
            while ((await heads.count()) > 0) await heads.first().click();
            const boards = await page.locator('.pad-board').count();
            if (boards > 0) seenIn.add(game);
            for (let i = 0; i < boards; i++)
                await checkBoard(page, i, { game, engine, size, expect });
        } finally {
            await ctx.close();
        }
    }
}
