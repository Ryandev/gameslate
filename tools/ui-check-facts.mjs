/*
 * An entry's facts on labelled lines, Where, Needs, Reward (design rule 10), measured on the demo
 * wherever an entry opens: a checklist row (ITEMS-32, from ui-check-marks), an item's details
 * (ITEMS-34), a Ref entry (QUEST-07), a timeline entry (MISSIONS-22) and a mission (MISSIONS-23),
 * and a reward in tiers one line a tier (ITEMS-35). Also a Ref entry's own picture (QUEST-08).
 */

import { closeRouted } from './close-routed.mjs';
import {
    forEachSubtab,
    openFolds,
    openPanel,
    panelTabs,
    pickSubtab,
    PANEL_LABEL,
} from './ui-check-nav.mjs';
import { pressFor, untilSo } from './ui-check-still.mjs';
import {
    CHECK_ICON,
    checkRefIcons,
    checkRefPictureWidth,
    refEntriesWithoutItem,
    withCheckActors,
    serveCheckIcon,
} from './ui-check-entry-icons.mjs';

/* what checkEntryFacts returns: the run fails on any that no demo game reached */
export const FACTS_REACHED = [
    'itemFacts',
    'refFacts',
    'refIcons',
    'pictureWidths',
    'missionFacts',
    'timelineFacts',
];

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

/*
 * The check's copy of a pack: every Ref card and item guide entry with a needs line and tiers,
 * every Ref entry with the check's picture (an item's own wins where it has one), and every main
 * mission with a where, needs and tiers (side ones are left alone: the timeline check measures
 * the first row on Side Quests).
 */
function withCheckFacts(pack) {
    const add = e => ({ ...e, needsText: e.needsText ?? CHECK_NEEDS, reward: CHECK_TIERS });
    const addRef = e => ({ ...add(e), icon: CHECK_ICON });
    const addMission = m =>
        m.group !== 'main'
            ? m
            : {
                  ...m,
                  location: undefined,
                  where: 'By the well.',
                  needsText: CHECK_NEEDS,
                  reward: CHECK_TIERS,
              };
    const cat = pack.catalogue;
    return {
        ...pack,
        catalogue: {
            ...cat,
            reference: cat.reference.map(s => ({ ...s, entries: s.entries.map(addRef) })),
            actorNotes: withCheckActors(cat.actorNotes),
            ...(cat.itemGuide ? { itemGuide: cat.itemGuide.map(add) } : {}),
            missions: cat.missions.map(addMission),
        },
    };
}

/* the check's copy of the daemon's views: every timeline entry with a where, needs and tiers */
function withCheckTimelineFacts(message) {
    if (typeof message !== 'string') return message;
    const msg = JSON.parse(message);
    if (msg.type !== 'pack:views') return message;
    const add = e => ({ ...e, where: 'At the inn.', needsText: CHECK_NEEDS, reward: CHECK_TIERS });
    const timelines = msg.views.timelines.map(t => ({ ...t, entries: t.entries.map(add) }));
    return JSON.stringify({ ...msg, views: { ...msg.views, timelines } });
}

/* the socket's messages passed through, a pack's views given the check's timeline facts */
async function routeCheckViews(page) {
    await page.routeWebSocket('**/ws', ws => {
        const server = ws.connectToServer();
        server.onMessage(m => ws.send(withCheckTimelineFacts(m)));
        ws.onMessage(m => server.send(m));
    });
}

/** Opens every closed section on the page shown. */
export async function openAllSections(page) {
    await openFolds(page);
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

/* A manual's first card or opened tile with facts, as a selector, on the page left showing. */
async function openManualFacts(page) {
    const pages = page.locator('.ref-bar-entry');
    for (let i = 0; i < (await pages.count()); i++) {
        await pickSubtab(pages.nth(i));
        const tile = page.locator('.ref-page .actor-tile-btn').first();
        if (await tile.count()) await pressFor(page, tile, '.actor-details');
        for (const scope of ['.actor-details', '.ref-page .relic-card:first-child'])
            if (await page.locator(`${scope} .facts`).count()) return scope;
    }
    return null;
}

/* QUEST-07: the first Ref card with a summary, opened, or a manual's card */
async function checkRefEntry(page, { game, expect }) {
    if (!(await page.locator('[data-panel-tab="reference"]').count())) return 0;
    await openPanel(page, 'Ref');
    await page.waitForTimeout(250);
    await openAllSections(page);
    let scope = '.guide-entry:has(> .guide-entry-body)';
    if (await page.locator('.ref-bar').count()) {
        scope = await openManualFacts(page);
        expect(game, scope !== null, 'Ref: no page of the manual shows an entry with facts');
        if (scope === null) return 0;
    } else {
        const head = page.locator('.guide-entry-head:visible').first();
        if (!(await head.count())) return 0;
        await pressFor(page, head, scope);
    }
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
        const picked = () => slots.nth(i).evaluate(el => el.classList.contains('is-selected'));
        await untilSo(picked, { maxMs: 2000 }); /* the last one's details may still be there */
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

/* MISSIONS-22: the first entry of a timeline on Side Quests, its facts before its detail */
async function checkTimelineEntry(page, { game, expect }) {
    await openPanel(page, 'Missions');
    await page.waitForTimeout(250);
    const sideTab = page.locator("button.inv-subtab:has-text('Side Quests')");
    if (!(await sideTab.count())) return 0;
    await pickSubtab(sideTab);
    const scope = '.timeline-list > .goal-item:first-child:has(.facts)';
    if (!(await page.locator(scope).count())) return 0;
    const at = 'Side Quests timeline:';
    const reached = await checkFactLines(page, { game, at, scope, expect });
    const laid = await page.$eval(scope, el => {
        const facts = el.querySelector('.facts')?.getBoundingClientRect();
        const detail = el.querySelector('.facts ~ .sq-fairy-reward')?.getBoundingClientRect();
        const main = el.querySelector('.goal-item-main')?.getBoundingClientRect();
        const right = el.querySelector('.goal-item-right')?.getBoundingClientRect();
        return {
            below: !detail || (facts !== undefined && detail.top >= facts.bottom),
            under:
                facts !== undefined &&
                main !== undefined &&
                right !== undefined &&
                facts.top >= Math.max(main.bottom, right.bottom) &&
                Math.abs(facts.left - main.left) < 1,
        };
    });
    expect(game, laid.below, `${at} an entry's detail isn't below its labelled facts`);
    expect(
        game,
        laid.under,
        `${at} an entry's facts sit beside its title or status, not under them`,
    ); /* MISSIONS-22 */
    await expectTiers(page, { game, at, scope, expect });
    return reached;
}

/* MISSIONS-23: the first main mission, its facts before its detail, under its title and status */
async function checkMissionRow(page, { game, expect }) {
    await openPanel(page, 'Missions');
    await page.waitForTimeout(250);
    const mainTab = page.locator("button.inv-subtab:has-text('Main Quests')");
    if (await mainTab.count()) await pickSubtab(mainTab);
    const scope = '.goal-list > .goal-item:has(> .goal-facts) >> nth=0';
    if (!(await page.locator(scope).count())) return 0;
    const at = 'Main Quests:';
    const row = page.locator(scope);
    const lines = await row.evaluate(el =>
        [...el.querySelectorAll('.facts > dt')].map(dt => dt.textContent),
    );
    expect(
        game,
        JSON.stringify(lines) === JSON.stringify(FACT_ORDER),
        `${at} a mission's facts read ${lines.join(', ')}, not Where, Needs, Reward`,
    ); /* MISSIONS-23 */
    const laid = await row.evaluate(el => {
        const box = q => el.querySelector(q)?.getBoundingClientRect();
        const facts = box('.facts');
        const detail = box('.facts ~ .sq-fairy-reward');
        const main = box('.goal-item-main');
        const right = box('.goal-item-right');
        const dts = [...el.querySelectorAll('.facts > dt')].map(d => d.getBoundingClientRect());
        return {
            below: !detail || (facts !== undefined && detail.top >= facts.bottom),
            under:
                facts !== undefined &&
                main !== undefined &&
                right !== undefined &&
                facts.top >= Math.max(main.bottom, right.bottom) &&
                Math.abs(facts.left - main.left) < 1,
            ownLines: dts.every((d, i) => i === 0 || d.top > dts[i - 1].top),
        };
    });
    expect(game, laid.ownLines, `${at} a mission's facts share a line`); /* MISSIONS-23 */
    expect(game, laid.below, `${at} a mission's detail isn't below its labelled facts`);
    expect(
        game,
        laid.under,
        `${at} a mission's facts sit beside its title or status, not under them`,
    ); /* MISSIONS-23 */
    const n = await row.locator('.fact.is-reward li').count();
    expect(
        game,
        n === CHECK_TIERS.length,
        `${at} ${n} reward tiers drawn, not ${CHECK_TIERS.length}`,
    ); /* MISSIONS-23 */
    return 1;
}

/* a picture of what was measured, to look at (not a baseline) */
async function shoot(page, scope, file) {
    await page.locator(scope).first().screenshot({ path: file });
}

/**
 * Opens the game in a page of its own whose pack and timelines give tiers and needs text, and
 * measures an item's details, a Ref entry and its picture, a mission and a timeline entry.
 * Returns what it reached.
 */
export async function checkEntryFacts(ctx, { game, url, expect, outDir }) {
    const page = await ctx.newPage();
    let withoutItem = 0;
    await page.route('**/api/packs/*', async route => {
        const resp = await route.fetch();
        if (!resp.ok()) return route.fulfill({ response: resp });
        const pack = await resp.json();
        withoutItem = refEntriesWithoutItem(pack).length;
        await route.fulfill({ response: resp, json: withCheckFacts(pack) });
    });
    await routeCheckViews(page);
    await serveCheckIcon(page, game);
    try {
        await page.goto(url);
        await page.waitForSelector('[data-panel-tab]');
        await page.waitForFunction(gid => localStorage.getItem('mabel.lastGameId') === gid, game);
        await page.waitForTimeout(300);
        const itemFacts = await checkItemDetail(page, { game, expect });
        if (itemFacts)
            await shoot(page, '.mm-mask-detail', `${outDir}/demo-${game}-facts-item.png`);
        const refFacts = await checkRefEntry(page, { game, expect });
        if (refFacts)
            await shoot(
                page,
                '.guide-entry:has(> .guide-entry-body), .actor-details, .ref-page .relic-card',
                `${outDir}/demo-${game}-facts-ref.png`,
            );
        const refIcons = await checkRefIcons(page, { game, expect, withoutItem });
        /* QUEST-18, at the phone's width and at iPad landscape */
        let pictureWidths = await checkRefPictureWidth(page, { game, expect, at: 'Ref (phone):' });
        const phone = page.viewportSize();
        await page.setViewportSize({ width: 1180, height: 820 });
        await page.waitForTimeout(250);
        pictureWidths += await checkRefPictureWidth(page, { game, expect, at: 'Ref (iPad):' });
        if (phone) await page.setViewportSize(phone);
        const missionFacts = await checkMissionRow(page, { game, expect });
        if (missionFacts)
            await shoot(
                page,
                '.goal-list > .goal-item:has(> .goal-facts)',
                `${outDir}/demo-${game}-facts-mission.png`,
            );
        const timelineFacts = await checkTimelineEntry(page, { game, expect });
        if (timelineFacts)
            await shoot(
                page,
                '.timeline-list > .goal-item:first-child:has(.facts)',
                `${outDir}/demo-${game}-facts-timeline.png`,
            );
        return { itemFacts, refFacts, refIcons, pictureWidths, missionFacts, timelineFacts };
    } finally {
        await closeRouted(page);
    }
}

/*
 * ITEMS-05, ITEMS-34, QUEST-07: a tapped slot's details lead with where to get it, on its own
 * line in the body colour under a Where label in the quiet ink, the label a checklist row uses
 * (design rule 10). Every slot on Items and Ref is tapped until one has a Where line; a game
 * whose entries all have one (WHERE_GAMES) must show it.
 */
const WHERE_GAMES = new Set(['ship-of-harkinian', 'wind-waker']);

/* the first Where line on the page shown: a slot's details, a tile's, or a card's own */
async function findWhereLine(page) {
    await openAllSections(page);
    const readLine = () =>
        page.evaluate(() => {
            const el = [
                ...document.querySelectorAll(
                    ':is(.mm-mask-detail, .actor-details, .relic-card) .fact.is-where',
                ),
            ].find(e => e.getClientRects().length > 0);
            if (!el) return null;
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
    let line = await readLine();
    const slots = page.locator('.mm-mask-slot:visible, .ref-page .actor-tile-btn:visible');
    for (let i = 0, n = await slots.count(); i < n && !line; i++) {
        await slots.nth(i).click();
        line = await readLine();
    }
    return line;
}

export async function checkWhereLines(page, game, expect) {
    /* the pages this game has: Doom has no Ref */
    const shown = new Set(await panelTabs(page));
    for (const label of [PANEL_LABEL.inventory, PANEL_LABEL.reference].filter(l => shown.has(l))) {
        await openPanel(page, label);
        let line = null;
        await forEachSubtab(page, async () => {
            if (!line) line = await findWhereLine(page);
        });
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
