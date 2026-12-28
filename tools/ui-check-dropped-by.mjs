#!/usr/bin/env node
/*
 * Offline check (docs/specs/items.md, ITEMS-96), in the real built CSS and a real browser at 320,
 * 390 and 820 px wide: an item's "Dropped by" line is a wrapped list of chips drawn as the card's
 * Needs chips are. The real FactLines and DroppedByText draw five names and "+3 more" beside a
 * Needs chip, and
 *  - the line has no comma;
 *  - each name is a button as high as the Needs chip, with an invisible touch area of at least
 *    44 x 44 px around it (THEME-05), the chips never overlap one another, and a tap on a chip's middle or its drawn edges is that chip (a neighbour's
 *    invisible touch area, which may reach past its own chip, never hides it);
 *  - "+3 more" is plain text of its own, after the names;
 *  - with things after the facts, at least 10 px below the line, and none extra under a Needs line (ITEMS-98);
 *  - nothing overflows sideways.
 * Pictures go to --out (default: the system temp folder). No baseline is read or written. Run
 * `yarn build:web` first; --append-css FILE adds rules after the built ones (to prove the check
 * fails on the old CSS).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const at = process.argv.indexOf('--out');
const OUT = at > 0 ? process.argv[at + 1] : os.tmpdir();
/* --append-css FILE: a stylesheet appended after the built one, to prove the check fails on the old rules */
const oldAt = process.argv.indexOf('--append-css');
const APPENDED = oldAt > 0 ? fs.readFileSync(process.argv[oldAt + 1], 'utf8') : '';
const WIDTHS = [320, 390, 820];
const TAP_PX = 44;
/* ITEMS-98: the room below the line before a place's divider (the card's 5 px gap and 6 px more) */
const MIN_GAP_BELOW = 10;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { NeedItems } from './packages/web/src/widgets/GuideBits.tsx';
import { stubGuide } from './packages/web/src/testing/guide.ts';
import { FactLines } from './packages/web/src/widgets/FactLines.tsx';
import { DroppedByText } from './packages/web/src/widgets/DroppedByLine.tsx';

const names = ['Stalfos', 'Poe Sisters', 'Wallmaster', 'Dead Hand', 'Big Octorok'].map(name => ({
    key: name,
    name,
}));
/* the card's real Needs chip (GuideBits NeedItems), its icon a 18 px picture as a pack's is */
const icon = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"/>');
const guide = stubGuide({ iconFor: () => icon });
const line = { kind: 'names', names, more: 3 };
const dropped = <DroppedByText line={line} show={() => undefined} />;
const host = document.createElement('div');
host.style.cssText = 'padding:12px;display:flex;flex-direction:column;gap:24px';
document.body.append(host);
/* a: Where, Dropped by, Needs. b: Dropped by last, then uses, notes and a place's rows, the real
 * order of EntryDetails. d: Needs last, then uses */
flushSync(() =>
    createRoot(host).render(
        <>
            <div id="a" className="mm-song-card">
                <FactLines
                    where="The vault."
                    needItems={<NeedItems guide={guide} needs={['key']} state={null} ctx={{}} />}
                    droppedBy={dropped}
                />
            </div>
            <div id="b" className="mm-song-card">
                <FactLines droppedBy={dropped} />
                <ul className="entry-uses">
                    <li>Opens the vault door.</li>
                </ul>
                <p className="mm-song-effect">A note.</p>
                <div className="quickref-rows">
                    <div className="quickref-row-item">
                        <span className="quickref-row-lbl">Place</span>
                        <p className="quickref-row-detail">The vault.</p>
                    </div>
                </div>
            </div>
            <div id="d" className="mm-song-card">
                <FactLines
                    where="The vault."
                    needItems={<NeedItems guide={guide} needs={['key']} state={null} ctx={{}} />}
                />
                <ul className="entry-uses">
                    <li>Opens the vault door.</li>
                </ul>
            </div>
        </>,
    ),
);
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'dropped-by.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: {
            'process.env.NODE_ENV': '"production"',
            __GAMESLATE_VERSION__: '"check"',
            'import.meta.env.BASE_URL': '"/"',
        },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/** In the page: the line's chips, the Needs chip beside it, and the page's own width. */
const measure = () => {
    /* the room between the last fact line and what follows the facts list */
    const gapAfter = sel => {
        const own = document.querySelector(sel);
        const next = own.closest('.facts').nextElementSibling;
        return next.getBoundingClientRect().top - own.getBoundingClientRect().bottom;
    };
    const dd = document.querySelector('#a .fact.is-droppedBy');
    const box = el => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height };
    };
    const area = el => {
        const c = window.getComputedStyle(el, '::after');
        return { w: parseFloat(c.width), h: parseFloat(c.height), content: c.content };
    };
    const needs = document.querySelector('#a .fact:not(.is-droppedBy) .guide-need');
    return {
        text: dd.textContent,
        needsH: needs ? needs.getBoundingClientRect().height : 0,
        chips: [...dd.querySelectorAll('button')].map(b => ({ ...box(b), area: area(b) })),
        hits: [...dd.querySelectorAll('button')].map(b => {
            const r = b.getBoundingClientRect();
            const mx = (r.left + r.right) / 2;
            const my = (r.top + r.bottom) / 2;
            /* the middle and the four drawn edges, 1.5 px inside */
            return [
                [mx, my],
                [r.left + 1.5, my],
                [r.right - 1.5, my],
                [mx, r.top + 1.5],
                [mx, r.bottom - 1.5],
            ].every(([x, y]) => {
                const hit = document.elementFromPoint(x, y);
                return hit === b || b.contains(hit);
            });
        }),
        gapBelow: gapAfter('#b .fact.is-droppedBy'),
        gapAfterNeeds: gapAfter('#d .fact:last-of-type'),
        moreTags: [...dd.children].filter(el => el.matches('.drop-more')).map(el => el.tagName),
        moreInteractive: dd.querySelectorAll(
            '.drop-more button, .drop-more a, button.drop-more, a.drop-more',
        ).length,
        more: [...dd.children].filter(el => el.matches('.drop-more')).map(el => el.textContent),
        lastIsMore: dd.lastElementChild?.matches('.drop-more') ?? false,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        ddOverflow: dd.scrollWidth - dd.clientWidth,
    };
};

const overlaps = (a, b) =>
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5;

function judge(width, m, ok) {
    ok(!m.text.includes(','), `${width}: ITEMS-96 the line has a comma ("${m.text}")`);
    ok(m.chips.length === 5, `${width}: ITEMS-96 ${m.chips.length} name buttons, not 5`);
    ok(m.needsH > 0, `${width}: the check found no Needs chip to match`);
    m.chips.forEach((c, i) => {
        ok(
            Math.abs(c.h - m.needsH) <= 1,
            `${width}: ITEMS-96 chip ${i} is ${c.h.toFixed(1)} px high, the Needs chip ${m.needsH.toFixed(1)}`,
        );
        ok(
            c.area.content !== 'none' && c.area.w >= TAP_PX - 0.5 && c.area.h >= TAP_PX - 0.5,
            `${width}: ITEMS-96 chip ${i} has a ${c.area.w} x ${c.area.h} px touch area`,
        );
    });
    for (let i = 0; i < m.chips.length; i++)
        for (let j = i + 1; j < m.chips.length; j++)
            ok(!overlaps(m.chips[i], m.chips[j]), `${width}: ITEMS-96 chips ${i} and ${j} overlap`);
    ok(
        m.more.length === 1 && m.more[0] === '+3 more' && m.lastIsMore,
        `${width}: ITEMS-96 "+3 more" is not the line's last text (${m.more.join('|')})`,
    );
    m.hits.forEach((hit, i) =>
        ok(
            hit,
            `${width}: ITEMS-96 a tap on the middle or an edge of chip ${i} is not that chip (a neighbour's touch area hides it)`,
        ),
    );
    ok(
        m.moreTags.join() === 'SPAN' && m.moreInteractive === 0,
        `${width}: ITEMS-96 "+3 more" is not plain text (${m.moreTags.join()})`,
    );
    ok(
        m.gapBelow >= MIN_GAP_BELOW,
        `${width}: ITEMS-98 ${m.gapBelow.toFixed(1)} px between the line and what follows it, under ${MIN_GAP_BELOW}`,
    );
    ok(
        m.gapAfterNeeds < MIN_GAP_BELOW,
        `${width}: ITEMS-98 a facts list ending in Needs got ${m.gapAfterNeeds.toFixed(1)} px below it, the extra room is for the Dropped by line`,
    );
    ok(m.overflow <= 0 && m.ddOverflow <= 0, `${width}: ITEMS-96 the line overflows sideways`);
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS) + APPENDED;
    const live = await script();
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const width of WIDTHS) {
            const page = await browser.newPage({ viewport: { width, height: 700 } });
            await page.route('http://dropped.test/', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'text/html',
                    body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                }),
            );
            await page.goto('http://dropped.test/');
            await page.addScriptTag({ content: live });
            const m = await page.evaluate(measure);
            judge(width, m, ok);
            await page.screenshot({ path: path.join(OUT, `dropped-by-${width}.png`) });
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (failures.length > 0) {
        console.error(
            `ui-check-dropped-by: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log('ui-check-dropped-by: the Dropped by line is a tidy list at 320, 390 and 820 px');
}

await main();
