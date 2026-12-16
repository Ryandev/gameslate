/*
 * An entry's facts on labelled lines, Where, Needs, Reward (design rule 10), measured on the demo
 * wherever an entry opens: a checklist row (ITEMS-32, from ui-check-marks), an item's details
 * (ITEMS-34) and a Ref entry (QUEST-07), and a reward in tiers one line a tier (ITEMS-35).
 */

import { openPanel, panelTabs, PANEL_LABEL } from './ui-check-nav.mjs';

const FACT_ORDER = ['Where', 'Needs', 'Reward'];

/*
 * Tiers for the check's own copy of the pack, the shape and length a game's would be: the pinned
 * plugins don't give tiers yet, and a check that never sees one holds nothing (testing.md).
 */
const CHECK_TIERS = [
    { count: 10, text: 'A bigger purse' },
    { count: 20, text: 'A stone that hums near secrets' },
    { count: 100, text: 'A big coin, each time you come back for one' },
];
const CHECK_NEEDS = 'Something that reaches, for the high ones.';

/** Each labelled line of the facts under `scope`, measured; [] when it shows none. */
async function measureFacts(page, scope) {
    return page.$$eval(`${scope} .facts > dt`, dts =>
        dts.map(dt => {
            const label = dt.getBoundingClientRect();
            const fact = dt.nextElementSibling?.getBoundingClientRect();
            return {
                text: dt.textContent,
                top: label.top,
                left: label.left,
                factTop: fact?.top,
                factBottom: fact?.bottom,
            };
        }),
    );
}

/**
 * The facts under `scope` each on a line of its own, under a label in one column, in the order
 * Where, Needs, Reward; tiers one a line, the count first. Returns 1 when there were facts to
 * measure, so a run can fail when nothing reached them.
 */
export async function checkFactLines(page, { game, at, scope, expect }) {
    const lines = await measureFacts(page, scope);
    if (lines.length === 0) return 0;
    const order = lines.map(l => l.text);
    expect(
        game,
        order.every((t, i) => FACT_ORDER.indexOf(t) > (i ? FACT_ORDER.indexOf(order[i - 1]) : -1)),
        `${at} the facts read ${order.join(', ')}, not Where, Needs, Reward`,
    ); /* ITEMS-32, ITEMS-34, QUEST-07 */
    lines.forEach((l, i) => {
        expect(
            game,
            i === 0 || l.top > lines[i - 1].factTop,
            `${at} ${l.text} isn't on a line of its own`,
        );
        expect(
            game,
            Math.abs(l.left - lines[0].left) < 1 && Math.abs(l.top - l.factTop) < 12,
            `${at} ${l.text}'s label isn't in the label column beside its fact`,
        );
    });
    const tiers = await page.$$eval(`${scope} .fact.is-reward li`, lis =>
        lis.map(li => ({ text: li.textContent, top: li.getBoundingClientRect().top })),
    );
    tiers.forEach((t, i) => {
        expect(
            game,
            /^\d+ · \S/.test(t.text),
            `${at} the tier "${t.text}" doesn't lead with its count`,
        );
        expect(
            game,
            i === 0 || t.top > tiers[i - 1].top,
            `${at} the tier "${t.text}" shares a line with the one before`,
        ); /* ITEMS-35 */
    });
    return 1;
}

/* the check's copy of a pack: every Ref card and item guide entry with a needs line and tiers */
function withCheckFacts(pack) {
    const add = e => ({ ...e, needsText: e.needsText ?? CHECK_NEEDS, reward: CHECK_TIERS });
    const cat = pack.catalogue;
    return {
        ...pack,
        catalogue: {
            ...cat,
            reference: cat.reference.map(s => ({ ...s, entries: s.entries.map(add) })),
            ...(cat.itemGuide ? { itemGuide: cat.itemGuide.map(add) } : {}),
        },
    };
}

/** Opens every closed section on the page shown. */
async function openAllSections(page) {
    const closed = page.locator('.ref-acc-head[aria-expanded="false"]:visible');
    for (let guard = 0; guard < 60 && (await closed.count()) > 0; guard++)
        await closed.first().click();
    await page.waitForTimeout(200);
}

/* ITEMS-35: the check's tiers all drawn, so the tier checks measured something */
async function expectTiers(page, { game, at, scope, expect }) {
    const n = await page.locator(`${scope} .fact.is-reward li`).count();
    expect(
        game,
        n === CHECK_TIERS.length,
        `${at} ${n} reward tiers drawn, not ${CHECK_TIERS.length}`,
    ); /* ITEMS-35 */
}

/* QUEST-07: the first Ref card with a summary, opened */
async function checkRefEntry(page, { game, expect }) {
    if (!(await page.locator('[data-panel-tab="reference"]').count())) return 0;
    await openPanel(page, 'Ref');
    await page.waitForTimeout(250);
    await openAllSections(page);
    const head = page.locator('.guide-entry-head:visible').first();
    if (!(await head.count())) return 0;
    await head.click();
    await page.waitForTimeout(150);
    const scope = '.guide-entry:has(> .guide-entry-body)';
    const reached = await checkFactLines(page, { game, at: 'Ref:', scope, expect });
    expect(game, reached === 1, 'Ref: an opened entry shows no labelled facts'); /* QUEST-07 */
    await expectTiers(page, { game, at: 'Ref:', scope, expect });
    return reached;
}

/* ITEMS-34: the first tapped item whose details have facts; what it's for sits below them */
async function checkItemDetail(page, { game, expect }) {
    await openPanel(page, 'Inventory');
    await page.waitForTimeout(250);
    const slots = page.locator('.mm-mask-slot:visible');
    for (let i = 0, n = await slots.count(); i < n; i++) {
        await slots.nth(i).click();
        await page.waitForTimeout(80);
        if (!(await page.locator('.mm-mask-detail .facts').count())) continue;
        const scope = '.mm-mask-detail';
        const reached = await checkFactLines(page, { game, at: 'Inventory:', scope, expect });
        const below = await page.$eval(scope, el => {
            const facts = el.querySelector('.facts')?.getBoundingClientRect();
            const uses = el.querySelector('.entry-uses')?.getBoundingClientRect();
            return !uses || !facts || uses.top >= facts.bottom;
        });
        expect(
            game,
            below,
            "Inventory: an item's uses aren't below its labelled facts",
        ); /* ITEMS-34 */
        await expectTiers(page, { game, at: 'Inventory:', scope, expect });
        return reached;
    }
    return 0;
}

/* a picture of what was measured, to look at (not a baseline) */
async function shoot(page, scope, file) {
    await page.locator(scope).first().screenshot({ path: file });
}

/**
 * Opens the game in a page of its own whose pack gives tiers and needs text, and measures an
 * item's details and a Ref entry. Returns what it reached.
 */
export async function checkEntryFacts(ctx, { game, url, expect, outDir }) {
    const page = await ctx.newPage();
    await page.route('**/api/packs/*', async route => {
        const resp = await route.fetch();
        if (!resp.ok()) return route.fulfill({ response: resp });
        await route.fulfill({ response: resp, json: withCheckFacts(await resp.json()) });
    });
    try {
        await page.goto(url);
        await page.waitForSelector('[data-panel-tab]');
        await page.waitForFunction(
            gid => localStorage.getItem('gameslate.lastGameId') === gid,
            game,
        );
        await page.waitForTimeout(300);
        const itemFacts = await checkItemDetail(page, { game, expect });
        if (itemFacts)
            await shoot(page, '.mm-mask-detail', `${outDir}/demo-${game}-facts-item.png`);
        const refFacts = await checkRefEntry(page, { game, expect });
        if (refFacts)
            await shoot(
                page,
                '.guide-entry:has(> .guide-entry-body)',
                `${outDir}/demo-${game}-facts-ref.png`,
            );
        return { itemFacts, refFacts };
    } finally {
        await page.close();
    }
}

/*
 * ITEMS-05, ITEMS-34, QUEST-07: a tapped slot's details lead with where to get it, on its own
 * line in the body colour under a Where label in the quiet ink, the label a checklist row uses
 * (design rule 10). Every slot on Items and Ref is tapped until one has a Where line; a game
 * whose entries all have one (WHERE_GAMES) must show it.
 */
const WHERE_GAMES = new Set(['ship-of-harkinian', 'wind-waker']);

export async function checkWhereLines(page, game, expect) {
    /* the pages this game has: Doom has no Ref */
    const shown = new Set(await panelTabs(page));
    for (const label of [PANEL_LABEL.inventory, PANEL_LABEL.reference].filter(l => shown.has(l))) {
        await openPanel(page, label);
        await openAllSections(page);
        const slots = page.locator('.mm-mask-slot:visible');
        let line = null;
        for (let i = 0, n = await slots.count(); i < n && !line; i++) {
            await slots.nth(i).click();
            line = await page.evaluate(() => {
                const el = document.querySelector('.mm-mask-detail .fact.is-where');
                if (!el || !el.getClientRects().length) return null;
                const probe = document.createElement('i');
                probe.style.color = 'var(--ink)';
                el.parentElement.append(probe);
                const ink = window.getComputedStyle(probe).color;
                probe.style.color = 'var(--muted)';
                const muted = window.getComputedStyle(probe).color;
                probe.remove();
                const lbl = el.previousElementSibling;
                return {
                    color: window.getComputedStyle(el).color,
                    label: lbl?.textContent,
                    labelColor: lbl ? window.getComputedStyle(lbl).color : null,
                    ink,
                    muted,
                };
            });
        }
        if (!line) {
            expect(game, !WHERE_GAMES.has(game), `${label}: no tapped slot shows where to get it`);
            continue;
        }
        expect(
            game,
            line.label === 'Where',
            `${label}: the where line is labelled "${line.label}"`,
        );
        expect(
            game,
            line.color === line.ink,
            `${label}: the where line isn't in the body colour (${line.color}, body ${line.ink})`,
        );
        expect(
            game,
            line.labelColor === line.muted,
            `${label}: the Where label isn't in the quiet ink (${line.labelColor}, quiet ${line.muted})`,
        );
    }
}
