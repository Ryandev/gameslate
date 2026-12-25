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
const segCross = (a, b, c, d) => side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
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

/**
 * What is wrong with one measured pad: `{ drawing, labels, rows, taps, lines: {key, points}[],
 * labelBoxes: {key, box}[], text: number[] (px), faded: {fg, bg} | null }`, boxes as {x, y, w, h}.
 */
export function padPageProblems(m) {
    const problems = [];
    m.lines.forEach((a, i) => {
        for (const b of m.lines.slice(i + 1))
            if (polyCross(a.points, b.points)) problems.push(`lines ${a.key} and ${b.key} cross`);
        for (const l of m.labelBoxes) {
            if (over(l.box, m.drawing)) problems.push(`label ${l.key} lies over the drawing`);
            if (l.key !== a.key && lineInBox(a.points, l.box))
                problems.push(`line ${a.key} lies over label ${l.key}`);
        }
    });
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
    if (m.faded && contrast(m.faded.fg, m.faded.bg) < TEXT_CONTRAST)
        problems.push(
            `a faded label is ${contrast(m.faded.fg, m.faded.bg).toFixed(2)}:1 (under ${TEXT_CONTRAST})`,
        );
    return problems;
}

/** Measured in the page: the first pad, as padPageProblems takes it; null where none is drawn. */
function measurePad() {
    const board = document.querySelector('.pad-board');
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
    const backdrop = el => {
        for (let n = el; n; n = n.parentElement) {
            const c = window.getComputedStyle(n).backgroundColor;
            if (c && !c.startsWith('rgba(0, 0, 0, 0') && c !== 'transparent') return c;
        }
        return 'rgb(0, 0, 0)';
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
        faded: faded ? { fg: window.getComputedStyle(faded).color, bg: backdrop(faded) } : null,
    };
}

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
            if ((await page.locator('.pad-board').count()) === 0) continue;
            /* one tapped: the box is open and the others are faded (PADREF-02) */
            const first = page.locator('.pad-label, .pad-row').first();
            await first.click();
            expect(
                game,
                (await page.locator('.pad-box').count()) === 1,
                `${engine} ${size}: no box`,
            );
            const m = await page.evaluate(measurePad);
            for (const p of padPageProblems(m)) expect(game, false, `${engine} ${size} pad: ${p}`);
        } finally {
            await ctx.close();
        }
    }
}
