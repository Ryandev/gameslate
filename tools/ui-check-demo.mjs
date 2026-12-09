#!/usr/bin/env node
/**
 * Offline UI check (`yarn ui:demo`, no PC): each game's `tools/demo-session.mjs` state in a
 * phone-sized headless browser, asserting on the structural UI (not live game data):
 *   - every game: tab bar fits at 360px, health/magic meters, zero page/console errors
 *   - Zelda: Ref accordion + songs, MM mask grid / OoT Quest Status, OoT side quests,
 *     hiding Ref in Settings removes the tab
 *   - Doom: map from local assets (Freedoom fixture) with pins, level-stats strip, weapon grid,
 *     pack chat chips (a chip answers offline and the turn survives a reload)
 *   - every game: no "No game streaming" banner while it runs; once it quits, the banner and the
 *     last game marked "Last played"
 * Screenshots land in `.harness/demo-*.png`.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, errors as playwrightErrors } from 'playwright';
import {
    checkLiveMarker,
    checkMapGestures,
    checkMapNotes,
    checkPinGroups,
    shownPinCount,
} from './ui-check-gestures.mjs';
import { checkLabelCollisions, checkPinAnchors } from './ui-check-pins.mjs';
import { checkTheme } from './ui-check-theme.mjs';
import { checkVitals } from './ui-check-vitals.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, '.harness');
fs.mkdirSync(OUT_DIR, { recursive: true });
const PORT = Number(process.env.GAMESLATE_DEMO_PORT ?? 14995);
/* the demo daemon's token (tools/demo-session.mjs): hex, or the web app ignores it */
const TOKEN = '0123456789abcdef0123456789abcdef';

const failures = [];
const expect = (game, cond, msg) => {
    if (!cond) failures.push(`[${game}] ${msg}`);
};

async function startDemo(game) {
    const child = spawn(process.execPath, [path.join(ROOT, 'tools/demo-session.mjs'), game], {
        env: { ...process.env, GAMESLATE_PORT: String(PORT) },
        stdio: 'ignore',
    });
    /* 30 s: room for a loaded machine (the demo waits as long for its daemon) */
    for (let i = 0; i < 300; i++) {
        try {
            if ((await fetch(`http://127.0.0.1:${PORT}/healthz`)).ok) return child;
        } catch {
            /* Not listening yet: keep polling. */
        }
        await new Promise(r => setTimeout(r, 100));
    }
    child.kill('SIGTERM');
    throw new Error(`demo for ${game} did not start`);
}

async function stopDemo(child) {
    /* a demo that already exited (it crashed during the check) sends no further 'exit' */
    if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        await new Promise(r => child.once('exit', r));
    }
    // The demo's daemon child shuts down asynchronously; wait until the port is free.
    for (let i = 0; i < 50; i++) {
        try {
            await fetch(`http://127.0.0.1:${PORT}/healthz`);
        } catch {
            return;
        }
        await new Promise(r => setTimeout(r, 100));
    }
}

/* No banner while the game streams; once it quits, "No game streaming" and the game as last played. */
async function checkGameQuits(page, game, demo) {
    expect(game, (await page.locator('.no-game').count()) === 0, 'no-game banner while live');
    demo.kill('SIGUSR1');
    try {
        await page.waitForSelector('.no-game', { timeout: 5000 });
    } catch (err) {
        if (!(err instanceof playwrightErrors.TimeoutError)) throw err;
        return expect(game, false, 'no "No game streaming" banner after the game quit');
    }
    const text = await page.locator('.no-game').innerText();
    expect(game, text.includes('No game streaming.'), `no-game banner said "${text}"`);
    expect(game, text.includes('Last played:'), `no-game banner said "${text}"`);
}

async function checkGame(browser, game, demo) {
    const ctx = await browser.newContext({
        viewport: { width: 360, height: 780 },
        deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
        // Resource failures are judged by URL below; the console line carries no URL.
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
            errors.push(m.text());
    });
    page.on('response', r => {
        // Optional local-assets files the demo doesn't extract: their 404s are expected.
        if (
            r.status() >= 400 &&
            !/\/local-assets\/[^/]+\/(assets-manifest|manifest|notes\/check-notes)\.json$/.test(
                r.url(),
            )
        )
            errors.push(`${r.status()} ${r.url()}`);
    });

    await page.goto(`http://localhost:${PORT}/#token=${TOKEN}`);
    await page.waitForSelector('.fm-tab');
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

    const tabs = await page.$$eval('.fm-tab', els => els.map(e => e.textContent.trim()));
    const want = (GAME_CHECKS[game] ?? checkZelda).tabs;
    expect(game, JSON.stringify(tabs) === JSON.stringify(want), `tabs were ${tabs}`);
    expect(
        game,
        !(await page.$eval('.fm-topbar', e => e.scrollWidth > e.clientWidth)),
        'topbar overflows at 360px',
    );

    await (GAME_CHECKS[game] ?? checkZelda).run(page, game);
    await checkVitals(page, game, expect);
    await checkPinPopover(page, game);
    await checkPinAnchors(page, game, expect);
    await checkMapNotes(page, game, expect);
    await checkMapGestures(page, game, expect);
    await checkLiveMarker(page, game, expect);
    await checkGameQuits(page, game, demo);

    expect(game, errors.length === 0, `page errors: ${errors.join(' | ')}`);
    await ctx.close();
}

/* Tapping a pin opens its card (hint, Mark as done, Ask AI, Dismiss); Dismiss closes it. */
async function checkPinPopover(page, game) {
    await page.click(".fm-tab:has-text('Map')");
    const pins = page.locator('.map-landmark');
    await pins
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => undefined);
    const count = Math.min(await pins.count(), 8);
    if (count === 0) return; // this demo map has no pins
    let opened = false;
    for (let i = 0; i < count && !opened; i++) {
        await pins.nth(i).click({ force: true });
        opened = await page
            .locator('.spot-popover')
            .waitFor({ timeout: 1000 })
            .then(() => true)
            .catch(() => false);
    }
    expect(game, opened, 'no map pin opened its card');
    if (!opened) return;
    const card = page.locator('.spot-popover');
    for (const label of ['Ask AI', 'Dismiss']) {
        expect(
            game,
            (await card.locator('button', { hasText: label }).count()) > 0,
            `pin card has no ${label}`,
        );
    }
    const guided = card.locator('button', { hasText: 'Guided step' });
    if (await guided.count()) {
        await guided.click();
        expect(
            game,
            (await card.locator('.spot-hint-copy.step2').count()) > 0,
            'Guided step showed nothing',
        );
    }
    await card.locator('button', { hasText: 'Dismiss' }).click();
    expect(
        game,
        (await page.locator('.spot-popover').count()) === 0,
        'Dismiss left the pin card open',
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
    expect(game, /E1M1/.test(strip) && /K 3\/24/.test(strip), 'level-stats strip missing');
    expect(game, strip.includes('Outer Prison'), 'map title from the local manifest missing');
    /* item labels only show when zoomed in, so look for the pins themselves */
    const pinLabels = await page.$$eval('.map-landmark .landmark-tag', els =>
        els.map(e => e.textContent ?? ''),
    );
    for (const label of ['Player Start', 'Blue Keycard', 'Exit']) {
        expect(game, pinLabels.includes(label), `map pin "${label}" missing`);
    }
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

    await page.click(".fm-tab:has-text('Inventory')");
    await page.waitForTimeout(300);
    const inv = await page.locator('body').innerText();
    for (const k of ['WEAPONS', 'KEYS', 'AMMO', '42/200']) {
        expect(game, inv.toUpperCase().includes(k), `inventory missing "${k}"`);
    }
    await page.screenshot({
        path: path.join(OUT_DIR, `demo-${game}-inventory.png`),
        fullPage: true,
    });

    await page.click(".fm-tab:has-text('Chat')");
    await page.waitForTimeout(300);
    const chat = await page.locator('body').innerText();
    for (const chip of ['Secrets left (4)', 'Where is the exit?']) {
        expect(game, chat.includes(chip), `chat chip "${chip}" missing`);
    }

    /* Asking via a chip answers (offline fallback; the demo has no LLM) and the turn survives a reload. */
    await page.click("button:has-text('Where is the exit?')");
    const reply = page.locator('.msg-reply-text').last();
    await reply.waitFor({ timeout: 5000 }).catch(() => undefined);
    expect(game, (await page.locator('.msg-user').count()) >= 1, 'chip did not post a user turn');
    expect(
        game,
        ((await reply.count()) ? (await reply.innerText()).trim() : '') !== '',
        'chip got no reply',
    );
    await page.reload();
    await page.click(".fm-tab:has-text('Chat')");
    await page.waitForTimeout(300);
    expect(game, (await page.locator('.msg-reply-text').count()) >= 1, 'chat turns lost on reload');
}

const checkZelda = {
    tabs: ['Map', 'Inventory', 'Missions', 'Ref', 'Chat'],
    run: checkZeldaPanels,
};

const GAME_CHECKS = {
    doom: { tabs: ['Map', 'Inventory', 'Missions', 'Chat'], run: checkDoom },
};

async function checkZeldaInventory(page, game) {
    // Inventory subscreen
    await page.click(".fm-tab:has-text('Inventory')");
    await page.waitForTimeout(300);
    const slots = await page.locator('.mm-mask-slot').count();
    if (game === '2ship2harkinian')
        expect(game, slots === 28, `expected 24 mask + 4 remains slots, got ${slots}`);
    else {
        /* by their own grids: the pack may draw others (Items, Equipment) beside them */
        const grid = t => page.locator(`div:has(> .sec-kicker:has-text('${t}')) .mm-mask-slot`);
        const got = `${await grid('Spiritual Stones').count()}+${await grid('Sage Medallions').count()}`;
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
    await page.click(".fm-tab:has-text('Missions')");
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

async function checkZeldaReference(page, game) {
    // Ref tab: accordion of >=4 sections; songs may be split across sections (OoT: songs + warps)
    await page.click(".fm-tab:has-text('Ref')");
    await page.waitForTimeout(300);
    const sections = await page.locator('.quickref-panel .ref-acc').count();
    expect(game, sections >= 4, `expected >=4 Ref sections, got ${sections}`);
    const heads = page.locator('.quickref-panel .ref-acc-head');
    for (let i = 0; i < (await heads.count()); i++) {
        if ((await heads.nth(i).getAttribute('aria-expanded')) === 'false')
            await heads.nth(i).click();
    }
    await page.waitForTimeout(150);
    const openBodies = await page.locator('.quickref-panel .ref-acc-body').count();
    expect(game, openBodies === sections, `expanded ${openBodies}/${sections} Ref sections`);
    const learnedLabel = await page.locator('.quickref-count-label').first().innerText();
    expect(
        game,
        !learnedLabel.startsWith('0 of'),
        `demo state has songs but Ref shows "${learnedLabel}"`,
    );
    // "All" in every gated section shows every song, learned or not
    const allPills = page.locator(".quickref-panel .d-pill:has-text('All')");
    for (let i = 0; i < (await allPills.count()); i++) await allPills.nth(i).click();
    await page.waitForTimeout(150);
    const songs = await page.locator('.quickref-panel .mm-song-card').count();
    expect(game, songs >= 12, `expected >=12 songs across Ref sections, got ${songs}`);
    // collapsing every section hides all bodies
    for (let i = 0; i < (await heads.count()); i++) {
        if ((await heads.nth(i).getAttribute('aria-expanded')) === 'true')
            await heads.nth(i).click();
    }
    await page.waitForTimeout(100);
    expect(
        game,
        (await page.locator('.quickref-panel .ref-acc-body').count()) === 0,
        'section bodies still visible after collapsing every section',
    );
    await page.screenshot({ path: path.join(OUT_DIR, `demo-${game}-ref.png`), fullPage: true });
}

async function checkZeldaPanels(page, game) {
    // Live counters must reach the screen: the demo MM clock advances one minute per frame.
    if (game === '2ship2harkinian') {
        const strip = page.locator('.mm-moonfall-strip');
        const before = await strip.innerText().catch(() => '');
        await page.waitForTimeout(1500);
        const after = await strip.innerText().catch(() => '');
        expect(game, before !== '' && before !== after, `clock strip did not tick ("${before}")`);
    }
    await checkTheme(page, game, expect);
    await checkZeldaInventory(page, game);
    await checkZeldaSideQuests(page, game);
    await checkZeldaReference(page, game);
    // Hiding Ref in Settings removes the tab
    await page.click('button[aria-label="Global settings"]');
    await page.waitForTimeout(250);
    await page.click(".panel-toggle-row:has-text('Quick Reference')");
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const tabsAfter = await page.$$eval('.fm-tab', els => els.map(e => e.textContent.trim()));
    expect(game, !tabsAfter.includes('Ref'), 'Ref tab still visible after hiding it');
}

const browser = await chromium.launch();
try {
    const games = (
        process.env.GAMESLATE_DEMO_GAMES ?? '2ship2harkinian,ship-of-harkinian,doom'
    ).split(',');
    for (const game of games) {
        /* a demo that won't start is this game's failure; the other games still run */
        let demo = null;
        try {
            demo = await startDemo(game);
            await checkGame(browser, game, demo);
        } catch (err) {
            failures.push(`[${game}] ${err.message}`);
        } finally {
            if (demo) await stopDemo(demo);
        }
    }
} finally {
    await browser.close();
}

if (failures.length) {
    console.error('UI demo check FAILED:\n  ' + failures.join('\n  '));
    process.exit(1);
}
console.log(`UI demo check passed (screenshots in ${path.relative(ROOT, OUT_DIR)}/demo-*.png)`);
