#!/usr/bin/env node
/**
 * Offline UI check (`yarn ui:demo`, no PC): each game's `tools/demo-session.mjs` state in a
 * phone-sized headless browser, asserting on the structural UI (not live game data):
 *   - every game: tab bar fits at 360px, health/magic meters, zero page/console errors
 *   - Zelda: Ref accordion + songs, MM mask grid / OoT Quest Status, OoT side quests,
 *     hiding Ref in Settings removes the tab
 *   - Doom: map from local assets (Freedoom fixture) with pins, level-stats strip, weapon grid,
 *     pack chat chips (a chip answers offline and the turn survives a reload)
 *   - Zelda: item and quest slots keep their shape at iPad landscape, in Chrome and WebKit
 *   - a game with no guide or map (Super Mario 64): Missions' empty card, its theme's pages
 *   - every game: no "No game streaming" banner while it runs; once it quits, the banner and the
 *     last game marked "Last played"
 *   - every game: a plugin's credits in its card's Credits dropdown and in About (SETTINGS-53)
 *   - Ship of Harkinian: the spoiler levels' question, each level, a Reveal (ui-check-spoilers)
 *   - the first game: the .local offer over the tabs, after the spoiler question (ui-check-host-switch)
 * Screenshots land in `.harness/demo-*.png`.
 */

import { launchWebkit } from './demo-webkit.mjs';
import { checkMapTilt, unmeasured } from './ui-check-tilt.mjs';
import { checkDoomPinTags } from './ui-check-doom-pins.mjs';
import { checkMapTools } from './ui-check-map-tools.mjs';
import { checkPartners, partnersUnreached } from './ui-check-partners.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import {
    checkLiveMarker,
    checkMapGestures,
    checkMapNotes,
    checkPinGroups,
    shownPinCount,
    tapPin,
} from './ui-check-gestures.mjs';
import { checkLabelCollisions, checkPinAnchors, placeNamesUnreached } from './ui-check-pins.mjs';
import { checkClockTicks, statusStripOnItems } from './ui-check-titles.mjs';
import { DEMO_LOCAL_ASSETS } from './demo-games.mjs';
import { demoPort, startDemo, stopDemo } from './demo-daemon.mjs';
import { checkGameQuits } from './ui-check-no-game.mjs';
import { checkScreens } from './ui-check-screens.mjs';
import { standaloneFailures } from './ui-check-standalone.mjs';
import { checkMapsBuild } from './ui-check-maps-build.mjs';
import { checkSpecs, specsMissed } from './ui-check-specs.mjs';
import { checkChecklistMarks } from './ui-check-marks.mjs';
import { checkEntryFacts, FACTS_REACHED } from './ui-check-facts.mjs';
import { checkCredits } from './ui-check-credits.mjs';
import { checkPluginFiles, pluginFilesUnreached } from './ui-check-plugin-files.mjs';
import { checkAiUsageBars } from './ui-check-ai-usage.mjs';
import { checkTheme } from './ui-check-theme.mjs';
import { checkVitals } from './ui-check-vitals.mjs';
import { openPanel, openSettings, panelTabs } from './ui-check-nav.mjs';
import { checkZeldaReference, countQuestStones } from './ui-check-ref.mjs';
import { checkWindWaker } from './ui-check-wind-waker.mjs';
import { showingEverything } from './demo-spoilers.mjs';
import { checkSpoilers } from './ui-check-spoilers.mjs';
import { checkHostSwitch } from './ui-check-host-switch.mjs';
import { endDemo } from './demo-stamp.mjs';
import { collectPageErrors } from './ui-check-csp.mjs';
import { counterRowUnreached } from './ui-check-counters.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, '.harness');
fs.mkdirSync(OUT_DIR, { recursive: true });
const PORT = await demoPort();
const failures = [];
/* what ui-check-marks and ui-check-facts reached: the run fails on any no game offered */
const REACHED = ['checklists', 'rowFacts', 'blankSlots', ...FACTS_REACHED];
const marksReached = Object.fromEntries(REACHED.map(what => [what, 0]));
const expect = (game, cond, msg) => {
    if (!cond) failures.push(`[${game}] ${msg}`);
};

/* checklist marks and every entry's labelled facts, counted for the run's "reached" check */
async function checkFacts(page, ctx, game) {
    const reached = await checkChecklistMarks(page, { game, expect });
    const url = `http://localhost:${PORT}/`;
    const facts = await checkEntryFacts(ctx, { game, url, expect, outDir: OUT_DIR });
    for (const [what, n] of Object.entries({ ...reached, ...facts })) marksReached[what] += n;
}

async function checkGame(browser, game, demo) {
    const ctx = await browser.newContext({
        viewport: { width: 360, height: 780 },
        deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    const errors = [];
    await collectPageErrors(page, errors);
    page.on('console', m => {
        // Resource failures are judged by URL below; the console line carries no URL.
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
            errors.push(m.text());
    });
    page.on('response', r => {
        // Optional local-assets files the demo doesn't extract: their 404s are expected. A notes
        // file (check notes, a pack's actorNotes) is "not built" when missing (checkNotes.ts).
        if (
            r.status() >= 400 &&
            !/\/local-assets\/[^/]+\/(assets-manifest|manifest|notes\/[\w.-]+)\.json$/.test(r.url())
        )
            errors.push(`${r.status()} ${r.url()}`);
    });

    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForSelector('[data-panel-tab]');
    // Wait for the live game state to arrive (not a fixed sleep): the app records the game id
    // once the daemon's state for it has been received.
    try {
        await page.waitForFunction(
            gid => localStorage.getItem('gameslate.lastGameId') === gid,
            game,
            { timeout: 15000 },
        );
    } catch (err) {
        await page.screenshot({ path: path.join(OUT_DIR, `demo-${game}-timeout.png`) });
        const seen = await page.evaluate(() => localStorage.getItem('gameslate.lastGameId'));
        const text = (await page.locator('body').innerText()).slice(0, 300).replace(/\s+/g, ' ');
        throw new Error(
            `no ${game} state after 15s (lastGameId=${seen}; page: "${text}"; errors: ${errors.join(' | ')})`,
            { cause: err },
        );
    }
    await page.waitForTimeout(300);

    const tabs = await panelTabs(page);
    const want = (GAME_CHECKS[game] ?? checkZelda).tabs;
    expect(game, JSON.stringify(tabs) === JSON.stringify(want), `tabs were ${tabs}`);
    expect(
        game,
        !(await page.$eval('.fm-topbar', e => e.scrollWidth > e.clientWidth)),
        'topbar overflows at 360px',
    );
    /* the tabs stop short of the cog: at 360 px a long tab name ran under it, which took the taps */
    const clash = await page.$eval('.fm-topbar', bar => {
        const tabs = bar.querySelector('.fm-panel-tabs')?.getBoundingClientRect();
        const cog = bar.querySelector('.fm-topbar-cog')?.getBoundingClientRect();
        return tabs && cog ? tabs.right - cog.left : 0;
    });
    expect(game, clash <= 0, `the tabs run ${clash}px under the cog at 360px`);

    await (GAME_CHECKS[game] ?? checkZelda).run(page, game);
    await checkSpecs(page, game, expect);
    await checkFacts(page, ctx, game);
    await checkAiUsageBars(page, game, expect, OUT_DIR);
    await checkVitals(page, game, expect);
    /* THEME-02 holds on every game's pages, not only the Zelda ports' (it ran only in their
     * checks until 2026-12-10, and an empty objectives line on the gold went unseen) */
    await checkTheme(page, game, expect);
    if (game in DEMO_LOCAL_ASSETS) {
        await checkPinPopover(page, game);
        await checkPinAnchors(page, game, expect);
        await checkMapNotes(page, game, expect);
        await checkMapGestures(page, game, expect);
        await checkMapTilt(page, game, expect);
        const url = `http://localhost:${PORT}/`;
        await checkMapTools(browser, { url, game, expect, outDir: OUT_DIR });
        await checkLiveMarker(page, game, expect);
        await checkPartners(page, game, expect);
        await checkMapsBuild(page, game, expect, OUT_DIR);
    }
    await checkGameQuits(page, game, demo, expect);

    expect(game, errors.length === 0, `page errors: ${errors.join(' | ')}`);
    await ctx.close();
}

/* Tapping a pin opens its card (hint, Mark as done, Ask AI); its X closes it, and there is no Dismiss (MAP-355). */
async function checkPinPopover(page, game) {
    await openPanel(page, 'Map');
    const pins = page.locator('.map-landmark');
    await pins
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => undefined);
    if ((await pins.count()) === 0) return; // this demo map has no pins
    let opened = false;
    for (let i = 0; i < (await pins.count()) && !opened; i++) {
        if (!(await tapPin(pins.nth(i)))) continue;
        opened = await page
            .locator('.spot-popover')
            .waitFor({ timeout: 1000 })
            .then(() => true)
            .catch(() => false);
    }
    expect(game, opened, 'no map pin a player could tap opened its card');
    if (!opened) return;
    const card = page.locator('.spot-popover');
    const buttons = text => card.locator('button', { hasText: text }).count();
    expect(game, (await buttons('Ask AI')) > 0, 'pin card has no Ask AI');
    expect(game, (await buttons('Dismiss')) === 0, 'pin card has a Dismiss beside its X (MAP-355)');
    const guided = card.locator('button', { hasText: 'Guided step' });
    if (await guided.count()) {
        await guided.click();
        expect(
            game,
            (await card.locator('.spot-hint-copy.step2').count()) > 0,
            'Guided step showed nothing',
        );
    }
    await card.locator('button[aria-label="Close hint card"]').click();
    expect(
        game,
        (await page.locator('.spot-popover').count()) === 0,
        'the X left the pin card open',
    );
}

/* Routes follow walkable ground (the extracted navigation graph), not a straight line through
 * walls; a secret's card offers one route through all the remaining secrets. */
async function checkWalkableRoute(page, game) {
    await page.locator('.map-landmark', { hasText: 'Exit' }).first().dispatchEvent('click');
    await page.click(".spot-popover button:has-text('Mark route')");
    await page.waitForTimeout(800);
    const d = (await page.locator('.map-route-line').getAttribute('d')) ?? '';
    const corners = (d.match(/L/g) ?? []).length;
    expect(game, corners >= 3, `route to the exit isn't following the map (${corners} segments)`);
    /* dispatch on the pin itself: crowded pins overlap, so a click at its position can hit another */
    await page.locator('.map-landmark.role-secret').first().dispatchEvent('click');
    const all = page.locator(".spot-popover button:has-text('Route all Secrets')");
    expect(game, (await all.count()) === 1, 'no "Route all Secrets" on a secret\'s card');
    if (await all.count()) {
        await all.click();
        await page.waitForTimeout(800);
        const many =
            ((await page.locator('.map-route-line').getAttribute('d')) ?? '').match(/L/g) ?? [];
        expect(game, many.length > corners, 'routing all secrets drew no longer route');
    }
    await page
        .locator('button[aria-label*="clear" i], .route-banner button')
        .last()
        .click()
        .catch(() => undefined);
}

/* The pack's pin categories: small stuff starts hidden, and toggling a category shows its pins. */
async function checkPinCategories(page, game) {
    const pins = () => shownPinCount(page);
    const before = await pins();
    await page.click('button[aria-label="map panel options" i]');
    const row = page.locator('.opt-row-btn', { hasText: 'Single ammo' });
    expect(game, (await row.count()) === 1, 'no "Single ammo" pin category in the map options');
    const scrolls = await page.$eval(
        '.panel-config-pop',
        el => window.getComputedStyle(el).overflowY === 'auto' && el.scrollHeight > el.clientHeight,
    );
    expect(game, scrolls, 'map options list does not scroll when it is taller than the map');
    if (!(await row.count())) return;
    expect(game, !(await row.locator('.chk.on').count()), '"Single ammo" should start hidden');
    await row.click();
    await page.waitForTimeout(200);
    const after = await pins();
    expect(game, after > before, `showing single ammo added no pins (${before} -> ${after})`);
    await row.click();
    await page.click('button[aria-label="map panel options" i]');
}

async function checkDoom(page, game) {
    /* pins render once the local map has loaded; a missing map fails the label checks below */
    await page
        .getByText('Player Start')
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => undefined);
    const strip = await page.locator('body').innerText();
    const stats = await statusStripOnItems(page);
    await openPanel(page, 'Map');
    expect(game, /E1M1/.test(stats) && /K 3\/24/.test(stats), 'level-stats strip missing on Items');
    /* the caption under the floors sets it in capitals */
    expect(game, /outer prison/i.test(strip), 'map title from the local manifest missing');
    /* item labels only show when zoomed in, so look for the pins themselves */
    const pinLabels = await page.$$eval('.map-landmark .landmark-tag', els =>
        els.map(e => e.textContent ?? ''),
    );
    /* the key's and the exit's pins read their objectives, Player Start its own (MAP-108) */
    checkDoomPinTags(game, pinLabels, expect, ROOT);
    expect(
        game,
        (await page.locator('.map-landmark .landmark-token.is-glyph.is-item-ring').count()) > 0,
        'no blue-ringed item glyphs',
    );
    await page.screenshot({ path: path.join(OUT_DIR, `demo-${game}-map.png`) });
    await checkLabelCollisions(page, game, expect);
    await checkPinCategories(page, game);
    await checkPinGroups(page, game, expect);
    await checkWalkableRoute(page, game);

    await openPanel(page, 'Inventory');
    await page.waitForTimeout(300);
    const inv = await page.locator('body').innerText();
    for (const k of ['WEAPONS', 'KEYS', 'AMMO', '42/200', 'MISSILES']) {
        expect(game, inv.toUpperCase().includes(k), `inventory missing "${k}"`);
    }
    /* Freedoom names its things its own way: the Handgun, never Doom's Pistol (DOOM-18) */
    const slots = await page.$$eval('.mm-mask-slot', els =>
        els.map(e => e.getAttribute('title') ?? ''),
    );
    expect(game, slots.includes('Handgun'), `no Handgun slot (${JSON.stringify(slots)})`);
    expect(
        game,
        !slots.some(t => /Pistol|Keycard|Skull Key|Chaingun|Rocket Launcher/.test(t)),
        `Doom's names in a Freedoom inventory (${JSON.stringify(slots)})`,
    );
    await page.screenshot({
        path: path.join(OUT_DIR, `demo-${game}-inventory.png`),
        fullPage: true,
    });

    await openPanel(page, 'Chat');
    await page.waitForTimeout(300);
    const chat = await page.locator('body').innerText();
    /* the level guide's own goal (idtech1 0.10.0) takes the exit chip's place: chips hold four */
    for (const chip of ['Secrets left (4)', 'Reach the exit']) {
        expect(game, chat.includes(chip), `chat chip "${chip}" missing`);
    }

    /* Asking via a chip answers (offline fallback; the demo has no LLM) and the turn survives a reload. */
    await page.click("button:has-text('Reach the exit')");
    const reply = page.locator('.msg-reply-text').last();
    await reply.waitFor({ timeout: 5000 }).catch(() => undefined);
    expect(game, (await page.locator('.msg-user').count()) >= 1, 'chip did not post a user turn');
    expect(
        game,
        ((await reply.count()) ? (await reply.innerText()).trim() : '') !== '',
        'chip got no reply',
    );
    await page.reload();
    await openPanel(page, 'Chat');
    await page.waitForTimeout(300);
    expect(game, (await page.locator('.msg-reply-text').count()) >= 1, 'chat turns lost on reload');
}

const checkZelda = {
    tabs: ['Map', 'Inventory', 'Missions', 'Ref', 'Chat'],
    run: checkZeldaPanels,
};

const GAME_CHECKS = {
    doom: { tabs: ['Map', 'Inventory', 'Missions', 'Ref', 'Chat'], run: checkDoom },
    'wind-waker': {
        tabs: ['Map', 'Inventory', 'Missions', 'Ref', 'Chat'],
        run: (page, game) => checkWindWaker(page, game, expect),
    },
    /* a game with no written guide: the N64 games' usual Missions, its empty card on the gold */
    'super-mario-64': { tabs: ['Map', 'Inventory', 'Missions', 'Ref', 'Chat'], run: checkNoGuide },
};

/* MISSIONS-12: the empty card is there (its contrast is THEME-02's, checked on every game) */
async function checkNoGuide(page, game) {
    await openPanel(page, 'Missions');
    await page.waitForTimeout(300);
    const empty = page.locator('.goal-section .empty-note');
    expect(game, (await empty.count()) > 0, "Missions' empty objectives line missing");
}

async function checkZeldaInventory(page, game) {
    // Inventory subscreen
    await openPanel(page, 'Inventory');
    await page.waitForTimeout(300);
    const inv = t => page.locator(`div:has(> .sec-kicker:has-text('${t}')) .mm-mask-slot`);
    if (game === '2ship2harkinian') {
        /* by grid: Items and Equipment are slot grids too since 0.8.30 */
        const got = `${await inv('Masks').count()}+${await inv('Boss Remains').count()}`;
        expect(game, got === '24+4', `expected 24 mask + 4 remains slots, got ${got}`);
    } else {
        /* on Inventory's own grids, or (packs from 0.5.2) on Quest's slot sections */
        let got = `${await inv('Spiritual Stones').count()}+${await inv('Medallions').count()}`;
        if (got === '0+0') got = await countQuestStones(page);
        expect(game, got === '3+6', `expected 3 stone + 6 medallion slots, got ${got}`);
    }
    // OoT collectible checklists only exist once notes/check-notes.json is built (not in the demo)
    if (
        game === 'ship-of-harkinian' &&
        (await page.locator('button[aria-label="Gold Skulltula checklist"]').count())
    ) {
        await page.click('button[aria-label="Gold Skulltula checklist"]');
        await page.waitForTimeout(200);
        expect(
            game,
            /\/100 collected/.test(await page.locator('.collect-sub').innerText()),
            'GS checklist header',
        );
        await page.keyboard.press('Escape');
    }
    expect(
        game,
        (await page.locator('.inv-panel .mm-song-card').count()) === 0,
        'songs leaked into Inventory',
    );
    await page.screenshot({
        path: path.join(OUT_DIR, `demo-${game}-inventory.png`),
        fullPage: true,
    });
}

async function checkZeldaSideQuests(page, game) {
    // Missions → Side Quests
    await openPanel(page, 'Missions');
    await page.waitForTimeout(300);
    await page.click("button.inv-subtab:has-text('Side Quests')");
    await page.waitForTimeout(300);
    const sideText = await page.locator('.missions-panel').innerText();
    if (game === 'ship-of-harkinian') {
        /* demo Link is an adult, so the child-only Happy Mask Shop is correctly hidden */
        for (const k of ['HOUSE OF SKULLTULA', 'BIGGORON TRADE', 'GREAT FAIRY SPELLS']) {
            expect(game, sideText.toUpperCase().includes(k), `side quests missing "${k}"`);
        }
    }
    await page.screenshot({ path: path.join(OUT_DIR, `demo-${game}-side.png`), fullPage: true });
}

async function checkZeldaPanels(page, game) {
    // Live counters must reach the screen: the demo MM clock advances one minute per frame.
    if (game === '2ship2harkinian') await checkClockTicks(page, game, expect);
    await checkZeldaInventory(page, game);
    await checkZeldaSideQuests(page, game);
    await checkZeldaReference(page, game, expect, OUT_DIR);
    /* every page is always on: Settings has no switches for them (2026-12-09) */
    await openSettings(page, 'Connection');
    expect(
        game,
        (await page.locator('.panel-toggle-row').count()) === 0,
        'Settings still lists page switches',
    );
    expect(game, (await panelTabs(page)).includes('Ref'), 'Ref tab missing');
}

const games = (
    process.env.GAMESLATE_DEMO_GAMES ??
    '2ship2harkinian,ship-of-harkinian,doom,super-mario-64,wind-waker'
).split(',');
/* Safari's engine through launchWebkit: here, or the laptop's from the gaming PC (#254); a missing
 * install fails there, naming the fix, rather than skipping */
const launch = async engine =>
    showingEverything(await (engine === webkit ? launchWebkit(engine) : engine.launch()), games);
const browser = await launch(chromium);
const safari = await launch(webkit);
try {
    for (const game of games) {
        /* a demo that won't start is this game's failure; the other games still run */
        let demo = null;
        try {
            demo = await startDemo(game, PORT);
            /* before checkGame, which ends by quitting the game */
            const where = { game, port: PORT, expect, outDir: OUT_DIR };
            await checkScreens(demo, { ...where, browser, safari, root: ROOT });
            await checkCredits(browser, where);
            await checkPluginFiles(browser, where);
            const spoilerOpts = { ...where, safari: safari.raw };
            await checkSpoilers(browser.raw, spoilerOpts);
            /* one game is enough: the offer is the shell's, the same for every game */
            if (game === games[0])
                await checkHostSwitch({ chromium: browser.raw, webkit: safari.raw }, where);
            await checkGame(browser, game, demo);
        } catch (err) {
            failures.push(`[${game}] ${err.message}`);
        } finally {
            if (demo) await stopDemo(demo, PORT);
        }
    }
} finally {
    await browser.close();
    await safari.close();
}

const only = process.env.GAMESLATE_DEMO_GAMES;
failures.push(...unmeasured(), ...counterRowUnreached(only), ...placeNamesUnreached(only));
failures.push(...pluginFilesUnreached(only), ...partnersUnreached(only), ...specsMissed(only));
if (!process.env.GAMESLATE_DEMO_GAMES)
    for (const [what, n] of Object.entries(marksReached))
        if (n === 0) failures.push(`ui-check-marks reached no ${what} in any demo game`);
/* the scripts that measure the built stylesheet on markup of their own (DEMO-58); not with a game subset */
failures.push(...standaloneFailures());

endDemo({ root: ROOT, outDir: OUT_DIR, failures, onlyGames: process.env.GAMESLATE_DEMO_GAMES });
