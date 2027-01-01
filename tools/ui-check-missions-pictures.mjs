#!/usr/bin/env node
/*
 * Offline check of Missions' pictures (docs/specs/missions.md, MISSIONS-42, 45, 46, 47, 48, 50) in
 * the real built CSS, in Chromium: an iPad (820 x 1180) draws picture cards four across, a phone
 * (390 x 844) the trail, both the Next card with its picture, the closed finished chapter's small
 * one, and a pack with no pictures the plain list. The page is the real Walkthrough with made-up
 * steps (ui-check-missions-pictures-entry.mjs). No screenshot is taken, so no baseline is touched.
 * Run `yarn build:web` first, then `node tools/ui-check-missions-pictures.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { howProblems } from './missions-how-problems.mjs';
import { trailInkProblems } from './missions-trail-ink.mjs';
import { measureLists, valueProblems } from './missions-value-problems.mjs';

/* the steps this check's walkthrough draws after the Next one */
const PICTURES_LATER_STEPS = 3;
import { load } from './ui-check-missions-pictures-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* the made-up page's gold: as dark at the bottom as Zelda's, where the plain page ink is 4.40:1 */
const DARK_GOLD_BOTTOM = '#947b43';
const TOLERANCE_PX = 1.5;
const SIZES = { ipad: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };

/* runs in the page: what the check reads, as numbers and words */
function measure() {
    const box = el => {
        const r = el.getBoundingClientRect();
        return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            w: r.width,
            h: r.height,
        };
    };
    const all = sel => [...document.querySelectorAll(sel)];
    const one = sel => document.querySelector(sel);
    const hero = one('.guide-next');
    const heroPic = hero?.querySelector('.step-pic.is-hero');
    const heroPlace = heroPic?.querySelector('.step-pic-place');
    const tiles = all('.step-grid .actor-tile');
    const stops = all('.step-trail > li');
    const nextStop = one('.step-trail > li.is-next .step-pic');
    const line = li => {
        const s = window.getComputedStyle(li, '::before');
        return { style: s.borderLeftStyle, width: s.borderLeftWidth, colour: s.borderLeftColor };
    };
    const mini = one('.guide-chapter:not(.is-open) .ref-acc-head .step-pic.is-mini');
    return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        hero: hero && {
            box: box(hero),
            pic: heroPic ? box(heroPic) : null,
            place: heroPlace ? box(heroPlace) : null,
            title: box(hero.querySelector('.guide-next-title')),
            subjects: all('.guide-next .step-pic-subjects img').map(box),
        },
        tiles: tiles.map(t => ({
            box: box(t),
            pic: box(t.querySelector('.step-pic')),
            badge: t.querySelector('.actor-tile-badge')
                ? box(t.querySelector('.actor-tile-badge'))
                : null,
            next: t.classList.contains('is-next'),
            outline: window.getComputedStyle(t.querySelector('.actor-tile-btn')).outlineStyle,
            outlineWidth: window.getComputedStyle(t.querySelector('.actor-tile-btn')).outlineWidth,
        })),
        stops: stops.map(li => ({
            done: li.classList.contains('is-done'),
            next: li.classList.contains('is-next'),
            pic: box(li.querySelector('.step-pic')),
            radius: window.getComputedStyle(li.querySelector('.step-pic')).borderTopLeftRadius,
            line: li === stops[stops.length - 1] ? null : line(li),
        })),
        nextShadow: nextStop ? window.getComputedStyle(nextStop).boxShadow : null,
        titleDecoration: all('.guide-step.is-done .guide-entry-title').map(
            t => window.getComputedStyle(t).textDecorationLine,
        ),
        mini: mini && { box: box(mini), radius: window.getComputedStyle(mini).borderTopLeftRadius },
        times: all('.goal-item:not(.unseen-row)').map(row => {
            const pic = row.querySelector('.step-pic.is-time:not(.is-bare)');
            return {
                row: box(row),
                pic: pic ? box(pic) : null,
                main: box(row.querySelector('.goal-item-main')),
            };
        }),
        quests: all('.goal-item').map(row => {
            const pic = row.querySelector('.step-pic, .unseen-mark');
            const words = row.querySelector('.goal-item-main, .unseen-row-label');
            return pic && { pic: box(pic), words: box(words) };
        }),
        ring: all('.guide-next .step-pic-ring').length,
        whole: !!heroPic?.classList.contains('is-whole'),
        unseen: all('.step-pic.is-unseen').length,
        directions: all('.guide-next .guide-step-text').length,
        showHow: all('.guide-next button').filter(b => b.textContent.trim() === 'Show how').length,
        pictures: all('.step-pic').length,
        grids: all('.step-grid, .step-trail').length,
        listRows: all('ol.guide-steps > li').length,
    };
}

/* runs in the page: the trail's names and the page behind them, for MISSIONS-52 */
function measureTrail() {
    const root = window.getComputedStyle(document.documentElement);
    const stateOf = li =>
        li.classList.contains('is-next')
            ? 'next'
            : li.classList.contains('is-done')
              ? 'done'
              : 'later';
    return {
        trailNames: [...document.querySelectorAll('.step-trail > li .guide-entry-title')].map(
            t => ({
                state: stateOf(t.closest('li')),
                colour: window.getComputedStyle(t).color,
            }),
        ),
        pageTop: root.getPropertyValue('--page-top'),
        pageBottom: root.getPropertyValue('--page-bottom'),
    };
}

const near = (a, b) => Math.abs(a - b) <= TOLERANCE_PX;

/* the messages of the checks that failed: a table keeps each function's branches few */
const failed = checks => checks.filter(([bad]) => bad).map(([, message]) => message);

const outside = (inner, frame) =>
    inner.left < frame.left - 1 ||
    inner.right > frame.right + 1 ||
    inner.top < frame.top - 1 ||
    inner.bottom > frame.bottom + 1;

function heroProblems(m, size, wide) {
    const { hero } = m;
    if (!hero?.pic) return ['MISSIONS-42: the Next card has no picture'];
    const { pic, place, title, subjects } = hero;
    const common = failed([
        [!place || outside(pic, place), 'MISSIONS-42: the place picture does not cover its frame'],
        [subjects.length !== 2, `MISSIONS-42: ${subjects.length} subjects drawn, wanted two`],
        [subjects.some(s => outside(s, pic)), 'MISSIONS-42: a subject sticks out of the picture'],
    ]);
    return common.concat(
        wide
            ? failed([
                  [
                      hero.box.w - pic.w > 4 || hero.box.h - pic.h > 4,
                      'MISSIONS-42: on an iPad the picture is not behind the whole card',
                  ],
                  [
                      subjects.some(s => s.left < title.right),
                      'MISSIONS-42: a subject lies over the words',
                  ],
              ])
            : failed([
                  [
                      title.top < pic.bottom - 24,
                      'MISSIONS-42: on a phone the words are not under the picture',
                  ],
                  [size.width < hero.box.w - 1, 'MISSIONS-42: the card is wider than the phone'],
              ]),
    );
}

function cardProblems(m) {
    const out = [];
    const { tiles } = m;
    if (tiles.length !== 6) return [`MISSIONS-45: ${tiles.length} cards drawn, wanted six`];
    const row = tiles.slice(0, 4);
    if (new Set(row.map(t => Math.round(t.box.top))).size !== 1)
        out.push('MISSIONS-45: the first four are not in one row');
    if (!(tiles[4].box.top > row[0].box.bottom - 1))
        out.push('MISSIONS-45: the fifth is not on a second row');
    if (
        tiles.some(
            t =>
                !near(t.box.w, row[0].box.w) ||
                !near(t.pic.w, row[0].pic.w) ||
                !near(t.pic.h, row[0].pic.h),
        )
    )
        out.push('MISSIONS-45: the cards are not all one size');
    if (!near(row[0].pic.w / row[0].pic.h, 4 / 3))
        out.push('MISSIONS-45: a picture is not four to three');
    tiles.forEach((t, i) => {
        const done = i < 2;
        if (done !== (t.badge !== null))
            out.push(`MISSIONS-45: card ${i + 1} ${done ? 'lacks' : 'has'} a tick`);
        if (t.badge && !(t.box.right - t.badge.right <= 14 && t.badge.top - t.box.top <= 14))
            out.push(`MISSIONS-45: the tick of card ${i + 1} is not in the top right corner`);
        const wantsOutline = i === 2;
        if (t.next !== wantsOutline)
            out.push(`MISSIONS-45: card ${i + 1} ${wantsOutline ? 'is not' : 'is'} the next`);
        if ((t.outline === 'solid' && t.outlineWidth === '3px') !== wantsOutline)
            out.push(`MISSIONS-45: card ${i + 1} ${wantsOutline ? 'is not' : 'is'} outlined`);
    });
    return out;
}

function stopProblems(s, i) {
    return failed([
        [
            !near(s.pic.w, s.pic.h) || s.pic.w < 60,
            `MISSIONS-46: stop ${i + 1} is not a round picture`,
        ],
        [parseFloat(s.radius) < s.pic.w / 2 - 1, `MISSIONS-46: stop ${i + 1} has square corners`],
    ]);
}

function trailProblems(m) {
    const { stops } = m;
    if (stops.length !== 6) return [`MISSIONS-46: ${stops.length} stops drawn, wanted six`];
    const [a, b, c] = stops.map(s => s.line);
    return stops.flatMap(stopProblems).concat(
        failed([
            [
                stops.filter(s => s.next).length !== 1 || !stops[2].next,
                'MISSIONS-46: the third stop is not the next',
            ],
            [
                m.nextShadow === null || m.nextShadow === 'none',
                'MISSIONS-46: the next stop has no larger ring',
            ],
            [
                a?.style !== 'solid' || b?.style !== 'solid',
                'MISSIONS-46: the line is not solid as far as it is done',
            ],
            [c?.style !== 'dotted', 'MISSIONS-46: the line is not dotted after the last done step'],
            [!a || !c || a.colour === c.colour, 'MISSIONS-46: the done line is not another colour'],
        ]),
    );
}

async function inPage(browser, sheet, markup, { size, frame = '' }) {
    const page = await browser.newPage({ viewport: size });
    const style = frame === 'page' ? ` style="--page-bottom:${DARK_GOLD_BOTTOM}"` : '';
    await page.setContent(
        `<!doctype html><html${frame ? ` data-frame="${frame}"` : ''}${style}><head><meta charset="utf-8"><style>${sheet}</style></head><body><div style="width:${size.width - 24}px;margin:12px">${markup}</div></body></html>`,
    );
    /* a lazy picture has no height until it loads, and the crop is measured on its height */
    await page.evaluate(() =>
        Promise.all(
            [...document.images].map(i => {
                i.loading = 'eager';
                return i.decode();
            }),
        ),
    );
    const m = {
        ...(await page.evaluate(measure)),
        ...(await page.evaluate(measureTrail)),
        ...(await page.evaluate(measureLists)),
    };
    await page.close();
    return m;
}

/* MISSIONS-51: a small rounded-rectangle picture beside each time, none where there is no time */
function timeProblems(m) {
    const [a, b, c] = m.times;
    return failed([
        [m.times.length !== 3, 'MISSIONS-51: three rows were not drawn'],
        [!a?.pic || !b?.pic, 'MISSIONS-51: an entry with a time has no picture'],
        [c?.pic !== null, 'MISSIONS-51: an entry with no time has a picture'],
        [
            [a, b].some(
                r => r?.pic && (r.pic.w > 80 || r.pic.h > 60 || r.pic.right > r.main.left + 1),
            ),
            'MISSIONS-51: the picture is not small and beside the title',
        ],
        [m.overflowX > 0, 'MISSIONS-51: the page is wider than the screen'],
    ]);
}

/* MISSIONS-60: the pictures, the space for one and the "?" are one size in one column, and so are
 * the words beside them */
function questProblems(m) {
    const rows = m.quests.filter(q => q !== null);
    const [first] = rows;
    if (rows.length !== 4 || !first)
        return [`MISSIONS-60: ${rows.length} rows with a picture's space, wanted four`];
    return failed([
        [first.pic.w > 80 || first.pic.h > 60, 'MISSIONS-59: the picture is not small'],
        [
            rows.some(
                r =>
                    !near(r.pic.w, first.pic.w) ||
                    !near(r.pic.h, first.pic.h) ||
                    !near(r.pic.left, first.pic.left),
            ),
            'MISSIONS-60: the pictures are not one size in one column',
        ],
        [
            rows.some(r => !near(r.words.left, first.words.left)),
            'MISSIONS-60: the words do not line up',
        ],
        [m.overflowX > 0, 'MISSIONS-60: the page is wider than the screen'],
    ]);
}

/* one screen size, with pictures: the Next card, the cards or the trail, the closed row */
function drawnProblems(m, size, wide) {
    return failed([
        [m.overflowX > 0, `the page is ${m.overflowX}px wider than the screen`],
        [
            !(
                m.mini &&
                m.mini.box.w > m.mini.box.h &&
                parseFloat(m.mini.radius) < m.mini.box.h / 2
            ),
            'MISSIONS-48: the finished chapter has no small rounded-rectangle picture',
        ],
        [
            m.titleDecoration.some(d => d !== 'none'),
            'MISSIONS-47: a finished step is struck through',
        ],
        [!wide && m.titleDecoration.length === 0, 'MISSIONS-47: no finished step was drawn'],
    ]).concat(heroProblems(m, size, wide), wide ? cardProblems(m) : trailProblems(m));
}

/* MISSIONS-52: measured against the page, not compared with one colour (tools/missions-trail-ink.mjs) */
function paperProblems(m) {
    return trailInkProblems({
        names: m.trailNames,
        pageTop: m.pageTop.trim(),
        pageBottom: m.pageBottom.trim(),
    });
}

async function sizeProblems(browser, sheet, drawn, [name, wide]) {
    const size = SIZES[name];
    const art = drawn({ wide, withArt: true });
    const m = await inPage(browser, sheet, art, { size });
    /* SPOILERS-56: at the middle level the steps after the next are "?" cards or stops, the same size */
    /* SPOILERS-77: `left` has the next step's how shown (k3's), as after a tap on Show how */
    const left = await inPage(
        browser,
        sheet,
        drawn({ wide, withArt: true, level: 'left', reveals: ['how:k3'] }),
        { size },
    );
    const closed = await inPage(browser, sheet, drawn({ wide, withArt: true, level: 'left' }), {
        size,
    });
    const plain = await inPage(browser, sheet, drawn({ wide, withArt: false }), { size });
    /* SPOILERS-55: before Hint at the first level, the place alone: whole, no ring, nobody */
    const first = await inPage(browser, sheet, drawn({ wide, withArt: true, level: 'found' }), {
        size,
    });
    /* MISSIONS-52: on pale paper the trail's names, a finished one's too, take the page's ink */
    const paper = wide ? null : await inPage(browser, sheet, art, { size, frame: 'page' });
    return failed([
        [
            plain.pictures !== 0 || plain.grids !== 0 || plain.listRows !== 6,
            'MISSIONS-50: a pack with no pictures is not drawn as the plain list',
        ],
        [
            !first.hero?.pic || !first.whole || first.ring > 0 || first.hero.subjects.length > 0,
            'SPOILERS-55: before Hint the Next card is not the whole place, no ring, nobody',
        ],
        [
            !first.hero?.place || outside(first.hero.place, first.hero.pic),
            'MISSIONS-75: the whole place sticks out of its picture',
        ],
    ])
        .concat(paper === null ? [] : paperProblems(paper))
        .concat(howProblems({ closed, opened: left, laterSteps: PICTURES_LATER_STEPS }))
        .concat(drawnProblems(m, size, wide))
        .concat(drawnProblems(left, size, wide).map(p => `at the middle level: ${p}`))
        .map(p => `${name}: ${p}`);
}

async function main() {
    const sheet = builtStylesheet(
        path.join(ROOT, 'packages/web/dist/assets'),
        path.join(ROOT, 'packages/web/src/widgets/step-pictures.css'),
    );
    const { drawn, clearTimes, sideQuests, values } = await load();
    const browser = await chromium.launch();
    const failures = [];
    try {
        for (const entry of [
            ['ipad', true],
            ['phone', false],
        ])
            failures.push(...(await sizeProblems(browser, sheet, drawn, entry)));
        for (const name of ['ipad', 'phone'])
            failures.push(
                ...questProblems(
                    await inPage(browser, sheet, sideQuests(), { size: SIZES[name] }),
                ).map(p => `${name}: ${p}`),
                ...timeProblems(
                    await inPage(browser, sheet, clearTimes(), { size: SIZES[name] }),
                ).map(p => `${name}: ${p}`),
                ...valueProblems(
                    await inPage(browser, sheet, values(), { size: SIZES[name], frame: 'page' }),
                    name === 'ipad',
                ).map(p => `${name}: ${p}`),
            );
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-missions-pictures: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        'ui-check-missions-pictures: cards, trail, Next card and plain list hold (MISSIONS-42 to 52, 59, 60, 77)',
    );
}

await main();
