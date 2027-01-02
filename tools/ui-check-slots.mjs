/*
 * Slot geometry at iPad landscape, in Chrome and in WebKit (Safari's engine): every item and quest
 * slot keeps its shape and stays clear of its neighbours (ITEMS-06). Why WebKit too: on
 * 2026-12-09 the slots were round in Chrome but stretched into pills, and ran into each other on
 * Quest, on the maintainer's iPad; only Safari drew them so. It was the icon pictures that
 * stretched them, and the demo has none (game art is built only on the player's PC), so the check
 * stands in for a built game: a manifest naming every icon and a large plain square for each.
 */

import path from 'node:path';
import zlib from 'node:zlib';
import { forEachSubtab, openFolds, openPanel } from './ui-check-nav.mjs';

export const IPAD_LANDSCAPE = { width: 1180, height: 820 };
/* a phone, where a short row's slots would otherwise grow to fill the row (ITEMS-11) */
export const PHONE = { width: 390, height: 844 };
/* a wide slot (a stone) is a card 60% as tall as it is wide (styles.css, .slot-grid-wide) */
const WIDE_RATIO = 0.6;
/* rounding of sub-pixel layout: a stretched slot is off by far more */
const RATIO_SLACK = 0.04;
/* ITEMS-10: the largest a slot grows (styles.css, --slot-max), square and wide */
const SLOT_MAX_PX = 96;
const WIDE_SLOT_MAX_PX = 160;

/* larger than any slot, as the real icons are, so a slot that gives way to its picture shows it */
const PLACEHOLDER_PX = 256;

/** A plain opaque square PNG, `px` wide: no game art. */
export function placeholderPng(px) {
    const crc = buf => {
        let c = ~0;
        for (const b of buf) {
            c ^= b;
            for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
        }
        return ~c >>> 0;
    };
    const chunk = (type, data) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
        const sum = Buffer.alloc(4);
        sum.writeUInt32BE(crc(body));
        return Buffer.concat([len, body, sum]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(px, 0);
    ihdr.writeUInt32BE(px, 4);
    ihdr.set([8, 2, 0, 0, 0], 8); /* 8-bit RGB */
    const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(px * 3, 0x88)]);
    const raw = Buffer.concat(Array.from({ length: px }, () => row));
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

/** Every id-like string in the pack: a superset of the icons its pages can ask for. */
export function idsIn(value, into = new Set()) {
    if (typeof value === 'string' && /^[a-z][a-z0-9_]*$/.test(value)) into.add(value);
    else if (Array.isArray(value)) value.forEach(v => idsIn(v, into));
    else if (value && typeof value === 'object') Object.values(value).forEach(v => idsIn(v, into));
    return into;
}

/** Serves the game as if its icons were built: every id listed, each a placeholder square. */
export async function servePlaceholderIcons(ctx, origin, game) {
    const resp = await fetch(`${origin}/api/packs/${encodeURIComponent(game)}`);
    if (!resp.ok) throw new Error(`pack for ${game}: HTTP ${resp.status}`);
    const icons = [...idsIn(await resp.json())];
    const png = placeholderPng(PLACEHOLDER_PX);
    await ctx.route(`**/local-assets/${game}/assets-manifest.json`, r =>
        r.fulfill({ json: { icons } }),
    );
    await ctx.route(`**/local-assets/${game}/icons/**`, r =>
        r.fulfill({ body: png, contentType: 'image/png' }),
    );
}

/** Each visible slot's box and the shape it should have, grid by grid. */
async function measureSlots(page) {
    return page.$$eval('.mm-mask-grid', grids => {
        /* every child of a slot stays inside its box (a picture or a name), to a pixel */
        const inside = slot => {
            const r = slot.getBoundingClientRect();
            for (const c of slot.children) {
                const k = c.getBoundingClientRect();
                const within =
                    k.left >= r.left - 1 &&
                    k.right <= r.right + 1 &&
                    k.top >= r.top - 1 &&
                    k.bottom <= r.bottom + 1;
                if (k.width > 0 && !within) return false;
            }
            return true;
        };
        const box = s => {
            const r = s.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height, inside: inside(s) };
        };
        return grids
            .filter(g => g.getClientRects().length > 0)
            .map(g => {
                const cs = window.getComputedStyle(g);
                return {
                    wide: g.classList.contains('slot-grid-wide'),
                    columns: Number(g.dataset.columns),
                    contentWidth:
                        g.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
                    gap: parseFloat(cs.columnGap),
                    slots: [...g.querySelectorAll('.mm-mask-slot')].map(box),
                };
            });
    });
}

const overlaps = (a, b) =>
    Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;

/** The problems with one page's slots, as messages. */
export function slotProblems(grids) {
    const problems = [];
    for (const grid of grids) {
        /* without its column count the full-row check (ITEMS-11) can't run: say so, don't pass */
        if (!(grid.columns > 0)) problems.push('a slot grid has no data-columns');
        const want = grid.wide ? WIDE_RATIO : 1;
        grid.slots.forEach((s, i) => {
            const ratio = s.h / s.w;
            if (Math.abs(ratio - want) > RATIO_SLACK)
                problems.push(`slot ${i} is ${Math.round(s.w)}x${Math.round(s.h)}, not ${want}:1`);
            if (!s.inside) problems.push(`slot ${i}'s content spills out of it`);
            const max = grid.wide ? WIDE_SLOT_MAX_PX : SLOT_MAX_PX;
            if (s.w > max + 1)
                problems.push(`slot ${i} is ${Math.round(s.w)} px wide, over ${max}`);
            /* ITEMS-11: no wider than a full row's slot, however few the row holds */
            const fullRow = (grid.contentWidth - (grid.columns - 1) * grid.gap) / grid.columns;
            if (s.w > fullRow + 1)
                problems.push(
                    `slot ${i} is ${Math.round(s.w)} px wide, over a full row's ${Math.round(fullRow)}`,
                );
            grid.slots.slice(i + 1).forEach((t, j) => {
                if (overlaps(s, t)) problems.push(`slots ${i} and ${i + 1 + j} overlap`);
            });
        });
    }
    return problems;
}

/** Each visible picture tile's box (a manual's lists draw these, not slots), and what is in it. */
async function measureTiles(page) {
    return page.$$eval('.ref-page .actor-tile', tiles =>
        tiles.map(tile => {
            const box = el => {
                const r = el.getBoundingClientRect();
                return { x: r.left, y: r.top, w: r.width, h: r.height };
            };
            const pic = tile.querySelector('.actor-tile-pic');
            const name = tile.querySelector('.actor-tile-name');
            return {
                ...box(tile),
                /* a held-back one is a "?" with no name of its own */
                name: tile.querySelector('.is-unseen') ? '?' : (name?.textContent ?? ''),
                pic: pic && { ...box(pic), loaded: pic.complete && pic.naturalWidth > 0 },
                label: name && box(name),
            };
        }),
    );
}

const holds = (outer, inner) =>
    inner.x >= outer.x - 1 &&
    inner.x + inner.w <= outer.x + outer.w + 1 &&
    inner.y >= outer.y - 1 &&
    inner.y + inner.h <= outer.y + outer.h + 1;

/** The problems with one page's picture tiles, as messages: the promise slots keep, kept by them. */
export function tileProblems(tiles) {
    const problems = [];
    tiles.forEach((t, i) => {
        const at = `tile ${i} ("${t.name}")`;
        if (!t.name) problems.push(`tile ${i} has no name`);
        if (t.pic && !t.pic.loaded) problems.push(`${at}'s picture didn't draw`);
        for (const part of [t.pic, t.label])
            if (part && !holds(t, part)) problems.push(`${at}'s content spills out of it`);
        if (t.pic && t.label && overlaps(t.pic, t.label))
            problems.push(`${at}'s name lies on its picture`);
        tiles.slice(i + 1).forEach((u, j) => {
            if (overlaps(t, u)) problems.push(`tiles ${i} and ${i + 1 + j} overlap`);
        });
    });
    return problems;
}

/**
 * Opens the demo in `browser` at iPad landscape, then on a phone, and checks the slots on
 * Inventory and on every Ref section (opened), or the tiles on every page of a Ref that is a manual. `ready(page)` waits for the game's state.
 */
export async function checkSlotGeometry(opts) {
    await checkSlotsAt({ ...opts, size: 'iPad', viewport: IPAD_LANDSCAPE });
    await checkSlotsAt({ ...opts, size: 'phone', viewport: PHONE });
}

/* One page with its folds open: its slots, its tiles, its counter cards. How many it drew. */
async function checkSlotPage(page, { game, at, expect, noCounters }) {
    await openFolds(page);
    /* the icons are lazy: scroll each into view, so it loads and takes its place */
    for (const img of await page.locator('.mm-mask-img, .actor-tile-pic').all())
        await img.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    /* a page with slots or tiles draws their icons, or the stand-in isn't being used */
    const slots = await page.locator('.mm-mask-slot').count();
    const icons = await page.locator('.mm-mask-img').count();
    expect(game, slots === 0 || icons > 0, `${at}: no slot icons drawn`);
    const tiles = await measureTiles(page);
    expect(game, tiles.length === 0 || tiles.some(t => t.pic), `${at}: no tile pictures drawn`);
    /* ITEMS-06, ITEMS-10 */
    const problems = slotProblems(await measureSlots(page));
    for (const p of [
        ...(await cardProblems(page, noCounters)),
        ...problems,
        ...tileProblems(tiles),
    ])
        expect(game, false, `${at}: ${p}`);
    return slots + tiles.length;
}

/** One visit's count of pages and of those with no counter card. The visit's own: the parts visit
 * side by side (DEMO-72), and one's empty pages once counted against another's. */
export function visitTally() {
    let pages = 0;
    let without = 0;
    return {
        page: () => void pages++,
        noCounters: () => void without++,
        sawCounters: () => without < pages,
    };
}

async function checkSlotsAt({ browser, engine, game, url, ready, expect, outDir, size, viewport }) {
    const ctx = await browser.newContext({ viewport });
    try {
        await servePlaceholderIcons(ctx, new URL(url).origin, game);
        const page = await ctx.newPage();
        await page.goto(url);
        await ready(page);
        const tally = visitTally();
        const { noCounters } = tally;
        for (const label of ['Inventory', 'Ref']) {
            await openPanel(page, label);
            let drawn = 0;
            await forEachSubtab(page, async name => {
                const at = `${engine} ${size} ${label}${name ? ` (${name})` : ''}`;
                tally.page();
                drawn += await checkSlotPage(page, { game, at, expect, noCounters });
                const tab = name ? `-${name.toLowerCase().replace(/\W+/g, '-')}` : '';
                const file = `demo-${game}-${size.toLowerCase()}-${engine}-${label.toLowerCase()}${tab}.png`;
                await page.screenshot({ path: path.join(outDir, file), fullPage: true });
            });
            /* measured something: these games draw slots or tiles on both */
            expect(game, drawn > 0, `${engine} ${size} ${label}: no slot or tile to measure`);
        }
        /* ITEMS-15 measured something: a slot game has counter cards on one of its pages */
        expect(
            game,
            tally.sawCounters(),
            `${engine} ${size}: no counter card to measure ITEMS-15 against`,
        );
    } finally {
        await ctx.close();
    }
}

/* ITEMS-115: the item in use is measured, not skipped: an inset rim in the game's rim colour, on a
 * held slot and on a missing one (a page frame's missing rule once won), and not on every slot of
 * the page. A page with no slot in use says nothing (the demo sets `equipped` on some games only) */
async function inUseProblems(page) {
    return page.$$eval('[data-frame="page"] .mm-mask-slot', slots => {
        const inUse = slots.filter(slot => slot.classList.contains('is-in-use'));
        if (inUse.length === 0) return [];
        const probe = document.createElement('i');
        probe.style.color = 'var(--equipped-rim)';
        inUse[0].append(probe);
        const rim = window.getComputedStyle(probe).color;
        probe.remove();
        const out = [];
        for (const slot of inUse) {
            const shadow = window.getComputedStyle(slot).boxShadow;
            const kind = slot.classList.contains('is-missing') ? 'missing' : 'held';
            if (!shadow.includes(rim) || !/\binset\b/.test(shadow))
                out.push(`the ${kind} slot in use has no inset rim in ${rim} (${shadow})`);
        }
        if (slots.length > 1 && inUse.length === slots.length)
            out.push('every slot of the page is in use, so none is told apart by its rim');
        return out;
    });
}

/* ITEMS-03: what you don't have is greyed, what you have carries no ring; a page with neither
 * kind of slot is skipped (the Map), one with only one kind can't compare and says so */
async function heldProblems(page) {
    return page.$$eval('[data-frame="page"] .mm-mask-slot', slots => {
        /* a pick-one grid's chosen slot is ringed on purpose (ITEMS-19), and so is the item in use (ITEMS-115) */
        const owned = slots.filter(
            s =>
                s.classList.contains('is-owned') &&
                !s.classList.contains('is-picked') &&
                !s.classList.contains('is-in-use'),
        );
        const missing = slots.filter(s => s.classList.contains('is-missing'));
        const out = [];
        if (owned.length === 0 && missing.length === 0) return [];
        for (const s of owned) {
            const ring = window.getComputedStyle(s).boxShadow;
            if (ring !== 'none') out.push(`a held slot is ringed (${ring})`);
        }
        /* a name stands in until the picture is built; the demo has pictures, so a name is set in
           a copy of a real slot of each kind and its ink read there */
        const nameInk = slot => {
            if (!slot?.parentElement) return null;
            const probe = slot.cloneNode(true);
            probe.querySelector('.mm-mask-img')?.remove();
            const name = probe.querySelector('.mm-mask-fallback') ?? document.createElement('span');
            name.className = 'mm-mask-fallback';
            name.textContent = 'Name';
            probe.append(name);
            slot.parentElement.append(probe);
            const ink = window.getComputedStyle(name).color;
            probe.remove();
            return ink;
        };
        /* ITEMS-36: not held is the empty place in the page, never the held one's filled disc */
        const fill = slot => (slot ? window.getComputedStyle(slot).backgroundColor : null);
        if (owned[0] && missing[0] && fill(owned[0]) === fill(missing[0]))
            out.push(
                `a missing slot has a held one's fill (${fill(owned[0])}), so it reads as held`,
            );
        const ownedInk = nameInk(owned[0]);
        const missingInk = nameInk(missing[0]);
        if (ownedInk && missingInk && ownedInk === missingInk)
            out.push(`a missing slot's name is in the held one's ink (${ownedInk}), not greyed`);
        for (const s of missing) {
            const img = s.querySelector('.mm-mask-img');
            if (img && !/grayscale/.test(window.getComputedStyle(img).filter))
                out.push("a missing slot's picture isn't greyed");
        }
        return [...new Set(out)];
    });
}

/* ITEMS-92: a slot's count ("×3") runs over a round slot's edge onto the pale page, so it carries the
 * slot's own fill under it. Not every page holds a counted item: the check sets one on a real slot */
async function countProblems(page) {
    return page.$$eval('[data-frame="page"] .mm-mask-slot:not(.is-blank)', slots => {
        const slot = slots.find(s => s.getBoundingClientRect().height > 0);
        if (!slot) return [];
        const count = document.createElement('span');
        count.className = 'slot-count';
        count.textContent = '×3';
        slot.append(count);
        const fill = window.getComputedStyle(count).backgroundColor;
        count.remove();
        const own = document.createElement('i');
        own.style.color = 'var(--slot-bg)';
        slot.append(own);
        const want = window.getComputedStyle(own).color;
        own.remove();
        return fill === want ? [] : [`a slot's count has no plate under it (${fill}, not ${want})`];
    });
}

/** What's wrong with the page's counter cards and slot fills (ITEMS-13, ITEMS-15, ITEMS-17);
 * `noCounters` is told of a page with no counter card for ITEMS-15 to measure. */
async function cardProblems(page, noCounters) {
    /* ITEMS-13: a checklist card's arrow sits in its label's row, centred under its icon */
    const problems = await page.$$eval('.counter-chev', chevs =>
        chevs.flatMap(c => {
            const card = c.closest('.counter-cell, .sq-upgrade-card');
            const icon = card?.querySelector('.counter-hd-icon');
            const label = card?.querySelector('.counter-lbl');
            if (!label) return ['an arrow with no label row beside it'];
            const mid = r => [r.left + r.width / 2, r.top + r.height / 2];
            const [ax, ay] = mid(c.getBoundingClientRect());
            const [, ly] = mid(label.getBoundingClientRect());
            /* a card without a picture has nothing to sit under: its row is still checked */
            const across = icon ? Math.abs(ax - mid(icon.getBoundingClientRect())[0]) : 0;
            const down = Math.abs(ay - ly);
            return across > 2 || down > 3
                ? [
                      `arrow ${Math.round(across)} px across from its icon, ${Math.round(down)} px off its label's row`,
                  ]
                : [];
        }),
    );
    /* ITEMS-15: a counter card's top row keeps an icon's height even with no icon and the
       unknown mark (ITEMS-30), so it lines up with a card beside it that has one. The demo's counters all
       show large values, so the check builds that card from a real one. */
    const rowProblem = await page.$$eval('.counter-top-row', rows => {
        const real = rows.find(r => r.getBoundingClientRect().height > 0);
        if (!real?.parentElement) return 'none';
        const probe = real.cloneNode(true);
        probe.querySelector('.counter-hd-icon')?.remove();
        const val = probe.querySelector('.counter-val');
        if (val) {
            val.className = 'unknown-mark counter-val is-untracked';
            val.textContent = '';
            val.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
            val.firstElementChild.setAttribute('width', '22');
            val.firstElementChild.setAttribute('height', '22');
        }
        real.parentElement.append(probe);
        const { height } = probe.getBoundingClientRect();
        const icon = parseFloat(
            window.getComputedStyle(probe).getPropertyValue('--counter-icon-px'),
        );
        probe.remove();
        if (!Number.isFinite(icon)) return "--counter-icon-px doesn't resolve on a counter card";
        return height + 0.5 < icon
            ? `a counter card with no icon is ${height.toFixed(1)} px tall at the top, under the icon's ${icon} px`
            : null;
    });
    if (rowProblem === 'none') noCounters();
    else if (rowProblem) problems.push(rowProblem);
    /* ITEMS-17: a slot on a page is opaque, so its name reads against the theme's surface */
    const seeThrough = await page.$$eval('.mm-mask-slot:not(.is-blank)', slots =>
        slots
            .map(s => window.getComputedStyle(s).backgroundColor)
            /* rgba's fourth value or color()'s "/ a", below 1 */
            .find(c => /^rgba\((?:[^,]+,){3}\s*(?:0|0?\.\d+)\)$|\/\s*(?:0|0?\.\d+)\)$/.test(c)),
    );
    if (seeThrough) problems.push(`a slot's fill lets the page through (${seeThrough})`);
    problems.push(...(await countProblems(page)));
    problems.push(...(await heldProblems(page)), ...(await inUseProblems(page)));
    return problems;
}
