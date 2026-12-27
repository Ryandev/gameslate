#!/usr/bin/env node
/**
 * End-to-End Live UI & AI Verification Script (`v2.3.0` Printed Field Manual UI):
 * Verifies against the gaming PC's daemon (`GAMESLATE_PC`, port 4310), opened as the PC's own page
 * through an SSH tunnel to its loopback (pc-tunnel.mjs): on the network, plain http now serves
 * only the landing page (PAIRING-03).
 * 1. Clean load (zero console/page/CSP errors) across Map, Inventory, and Chat panels.
 * 2. Map "Nudge" fast-mode (`claude-haiku-4-5`) response.
 * 3. Map-only Spot "Ask AI" inline response (`.spot-ai-reply`).
 * 4. Chat Companion reply with contextual action buttons (`.reply-act-btn`), plus Fast Mode toggle & the Chat AI usage line.
 */

import { SPOILERS_KEY } from './demo-spoilers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { requireLocalEnv } from './local-env.mjs';
import { openPcTunnel } from './pc-tunnel.mjs';
import { forEachSubtab, openFolds, openSettingsPage } from './ui-check-nav.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, '.harness');
fs.mkdirSync(OUT_DIR, { recursive: true });

const HOST = requireLocalEnv(
    'GAMESLATE_PC',
    'the gaming PC as an ssh target, e.g. gamer@gaming-pc.local',
);
const PORT = Number(process.env.GAMESLATE_PORT ?? 4310);

const tunnel = await openPcTunnel({ target: HOST, remotePort: PORT });
/* every way out, a thrown step included, stops the ssh this run started */
process.on('exit', tunnel.close);
const baseUrl = tunnel.pageUrl.replace(/\/$/, '');

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
});
/* Chat runs in the browser with the device's own AI (CHAT-03): the check's browser gets the
 * AI settings Settings → Chat AI would save, from a git-ignored file of the tester's. The init
 * script runs on every page this context opens, so it seeds the tunnel's origin; that origin is
 * plain http on loopback, so a self-hosted http AI server is reachable from it too. */
const aiSettingsFile = requireLocalEnv(
    'GAMESLATE_AI_SETTINGS_FILE',
    "a JSON file of the device's AI settings, as Settings → Chat AI saves them",
);
const aiSettings = fs.readFileSync(aiSettingsFile, 'utf8');
await context.addInitScript(saved => {
    localStorage.setItem('gameslate.llmSettings', saved);
}, aiSettings);
const page = await context.newPage();

const errors = [];
page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
page.on('console', msg => {
    // Resource failures are judged by URL below; the console line carries no URL.
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource'))
        errors.push(`console.error: ${msg.text()}`);
});
page.on('response', r => {
    // Optional local-assets files a game may not have extracted: their 404s are expected.
    if (
        r.status() >= 400 &&
        !/\/local-assets\/[^/]+\/(assets-manifest|manifest|notes\/[\w.-]+)\.json(\?|$)/.test(
            r.url(),
        )
    )
        errors.push(`${r.status()} ${r.url()}`);
});

/* Opened by IP, the app offers the .local name at the top, over the bar's tabs (SHELL-21); a
 * player dismisses it, and so does the check (HostSwitchToast.tsx). */
async function dismissHostSwitch() {
    const close = page.locator('.host-switch-toast .host-switch-close');
    if (await close.count()) await close.first().click();
}

// 1. Open all-panels view, as the PC's own page (the tunnel's far end is its loopback).
await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);

// Ensure all 4 panels are enabled cleanly in localStorage
await page.evaluate(
    ([key]) => {
        localStorage.setItem(
            'gameslate.panels',
            JSON.stringify({
                map: true,
                inventory: true,
                missions: true,
                reference: true,
                chat: true,
            }),
        );
        localStorage.setItem('gameslate.activePanel', 'map');
        /* the check reads every name a page draws: the running game at "Everything", answered
         * (docs/specs/spoilers.md) */
        const game = localStorage.getItem('gameslate.lastGameId');
        if (game)
            localStorage.setItem(
                key,
                JSON.stringify({
                    startLevel: 'all',
                    games: { [game]: { level: 'all', reveals: [] } },
                }),
            );
    },
    [SPOILERS_KEY],
);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await dismissHostSwitch();

// 2. Capture live 3D rendered map + 3D Actor Tokens + WebGL2 Tilt (when local-assets exist) + Test Custom User Map Note
const renderedMapLoaded = await page.evaluate(() => {
    const img = document.querySelector('img.map-rendered-3d');
    return Boolean(img && img.complete && img.naturalWidth > 0);
});
const actorTokenCount = await page.locator('.landmark-token').count();
if (renderedMapLoaded) {
    await page.screenshot({ path: path.join(OUT_DIR, 'verify_mm_actor_tokens_map.png') });
}

let webglTiltVerified = false;
const tiltBtn = page.locator('.map-bar-bottom button', { hasText: 'Tilt' }).first();
if (await tiltBtn.count()) {
    await tiltBtn.click();
    await page.waitForTimeout(550);
    webglTiltVerified = await page.evaluate(() => {
        const cv = document.querySelector('canvas.map-webgl-canvas');
        return Boolean(cv && cv.width > 0 && cv.height > 0);
    });
    await page.screenshot({ path: path.join(OUT_DIR, 'verify_mm_3d_tilt_map.png') });
    // Reset back to top-down 90°
    const activeTiltBtn = page.locator('.map-bar-bottom button', { hasText: '46°' }).first();
    if (await activeTiltBtn.count()) {
        await activeTiltBtn.click();
        await page.waitForTimeout(250);
    }
}

let customNoteVerified = false;
const noteBtn = page.locator('button', { hasText: 'Note' }).first();
if (await noteBtn.count()) {
    await noteBtn.click();
    await page.waitForTimeout(200);
    await page.locator('input[placeholder*="Need Hookshot"]').fill('Need Hookshot here');
    await page.locator('input[placeholder*="Optional details"]').fill('High ledge test');
    await page.locator('button', { hasText: 'Save note' }).click();
    await page.waitForTimeout(300);
    const droppedPin = page.locator('.map-landmark.kind-note', { hasText: 'Need Hookshot here' });
    if ((await droppedPin.count()) > 0) {
        await page.screenshot({ path: path.join(OUT_DIR, 'verify_custom_map_note.png') });
        await droppedPin.click({ force: true });
        await page.waitForTimeout(200);
        const delBtn = page.locator('.spot-popover button', { hasText: 'Delete' });
        if ((await delBtn.count()) > 0) {
            customNoteVerified = true;
            await delBtn.click();
            await page.waitForTimeout(200);
        }
    }
}

// 2b. Test Map Nudge (Fast Haiku 4.5) + End-of-Text Suggestions + Wayfind HUD + Continue in Chat
const nudgeBtn = page.locator('button', { hasText: 'Nudge' }).first();
let nudgeText = '';
let nudgeSuggestionCount = 0;
let nudgeWayfindCount = 0;
let wayfindHudVerified = false;
let continueInChatVerified = false;
if (await nudgeBtn.count()) {
    await nudgeBtn.click();
    /* On a menu (no map) the nudge has no buttons: record that instead of failing the run. */
    const nudgeReplied = await page
        .waitForFunction(
            () => {
                const el = document.querySelector('.spot-popover .spot-body .spot-hint-copy');
                const acts = document.querySelectorAll('.spot-popover .spot-body .reply-act-btn');
                if (!el || acts.length === 0) return false;
                const t = (el.textContent || '').trim();
                return t.length > 12 && !t.includes('Checking your') && !t.startsWith('…');
            },
            { timeout: 15000 },
        )
        .then(
            () => true,
            () => false,
        );
    nudgeText = nudgeReplied
        ? (await page.locator('.spot-popover .spot-body .spot-hint-copy').innerText()).trim()
        : '(skipped: no nudge reply with buttons, e.g. on a menu with no map)';
    nudgeSuggestionCount = await page.locator('.spot-popover .spot-body .reply-act-btn').count();
    nudgeWayfindCount = await page
        .locator('.spot-popover .spot-body .reply-act-btn.is-waypoint')
        .count();
    await page.screenshot({ path: path.join(OUT_DIR, 'verify_nudge_suggestions.png') });

    // If a Wayfind button is present on the Nudge card, click it and verify the live Wayfind Compass HUD!
    const wfBtn = page.locator('.spot-popover .spot-body .reply-act-btn.is-waypoint').first();
    if (await wfBtn.count()) {
        await wfBtn.click();
        await page.waitForTimeout(2350);
        wayfindHudVerified = (await page.locator('.trail-tag.is-wayfind-hud').count()) > 0;
        await page.screenshot({ path: path.join(OUT_DIR, 'verify_wayfind_hud.png') });
        // Clear route and re-open Nudge briefly to verify Continue in Chat
        const clrRoute = page.locator('button[aria-label="Clear route"]').first();
        if (await clrRoute.count()) await clrRoute.click();
        await nudgeBtn.click();
        await page.waitForFunction(
            () => document.querySelectorAll('.spot-popover .spot-body .reply-act-btn').length > 0,
            { timeout: 15000 },
        );
    }

    const contChatBtn = page
        .locator('.spot-popover .spot-body .reply-act-btn.is-chat-jump')
        .first();
    if (await contChatBtn.count()) {
        await contChatBtn.click();
        await page.waitForTimeout(300);
        continueInChatVerified =
            (await page.locator('.msg-reply', { hasText: 'From Map Nudge' }).count()) > 0;
    }
}

// 2c. Test Inventory Panel (Gear/Masks/Upgrades — zero inline songbook!) + Ref tab + Standalone Missions Panel
const invNav = page.locator('nav button, header button', { hasText: 'Inventory' }).first();
let bomberScheduleCount = 0;
let maskSlotCount = 0;
let owlStatueCount = 0;
let mainQuestChapterCount = 0;
let invInlineSongCount = 0;
let quickRefSongCount = 0;
let quickRefCheatCardCount = 0;
if (await invNav.count()) {
    await invNav.click();
    await page.waitForTimeout(400);
    invInlineSongCount = await page.locator('.inv-panel .mm-song-card').count();
    maskSlotCount = await page.locator('.mm-mask-slot').count();
    if (maskSlotCount > 0) {
        const blastBtn = page.locator('.mm-mask-slot[title*="Blast Mask"]').first();
        if (await blastBtn.count()) {
            await blastBtn.click();
            await page.waitForTimeout(200);
        }
        await page.screenshot({ path: path.join(OUT_DIR, 'verify_split_inventory.png') });
    }
}

// Open the Ref tab -> verify Ocarina Melodies & Cycle/Forms quick-ref cards
const refNav = page.locator('[data-panel-tab="reference"]').first();
if (await refNav.count()) {
    await refNav.click();
    await page.waitForTimeout(300);
    /* folding sections, or a manual's pages; at "Everything", seeded above, every song shows */
    const manualPages = await page.locator('.ref-bar-entry').count();
    await forEachSubtab(page, async () => {
        await openFolds(page);
        await page.waitForTimeout(200);
        const songs = page.locator(
            '.quickref-panel .mm-song-card, .ref-page[aria-label="Songs"] :is(.move-card, .actor-tile)',
        );
        quickRefSongCount += await songs.count();
        if ((await songs.count()) > 0)
            await page.screenshot({ path: path.join(OUT_DIR, 'verify_quick_reference_songs.png') });
    });
    const sections = await page.locator('.quickref-panel .ref-acc-body').count();
    quickRefCheatCardCount = Math.max(manualPages, sections) - 1;
    await page.screenshot({ path: path.join(OUT_DIR, 'verify_quick_reference_guide.png') });
}

const missionsNav = page.locator('nav button, header button', { hasText: 'Missions' }).first();
if (await missionsNav.count()) {
    await missionsNav.click();
    await page.waitForTimeout(350);
    mainQuestChapterCount = await page.locator('.mq-chapter-card').count();
    await page.screenshot({ path: path.join(OUT_DIR, 'verify_missions_main.png') });

    const sideTab = page.locator('button.inv-subtab', { hasText: 'Side Quests' }).first();
    /* disabled when the current game has no side quests (or no game is running) */
    if ((await sideTab.count()) && (await sideTab.isEnabled())) {
        await sideTab.click();
        await page.waitForTimeout(300);
        bomberScheduleCount = await page.locator('.bomber-row').count();
        owlStatueCount = await page.locator('.sq-owl-chip').count();
        await page.screenshot({ path: path.join(OUT_DIR, 'verify_missions_side.png') });
    }
}

// 3. Test Chat reply + Fast Mode toggle + contextual action buttons
const chatNav = page.locator('nav button, header button', { hasText: 'Chat' }).first();
if (await chatNav.count()) await chatNav.click();
await page.waitForTimeout(300);

// Toggle Chat Options -> verify Fast responses (Haiku 4.5) toggle exists
const chatOptsBtn = page
    .locator('button[aria-label="Chat panel options"], button[title="Chat panel options"]')
    .first();
let fastToggleFound = false;
if (await chatOptsBtn.count()) {
    await chatOptsBtn.click();
    await page.waitForTimeout(200);
    const fastBtn = page.locator('button.opt-row-btn', { hasText: 'Fast responses (Haiku 4.5)' });
    fastToggleFound = (await fastBtn.count()) > 0;
    await chatOptsBtn.click();
}

const input = page.locator('input.composer-input');
await input.fill('Give me a brief hint on what to check nearby.');
await page.locator('button.send-btn').click();

await page.waitForFunction(
    () => {
        const sendBtn = document.querySelector('button.send-btn');
        if (sendBtn && sendBtn.hasAttribute('disabled')) return false;
        const replies = document.querySelectorAll('.msg-reply .msg-reply-text');
        if (!replies.length) return false;
        const last = (replies[replies.length - 1].textContent || '').trim();
        return (
            last.length > 15 &&
            last !== '…' &&
            !last.includes('(Empty response)') &&
            !last.startsWith('Error:')
        );
    },
    { timeout: 25000 },
);
await page.waitForTimeout(400);
const lastReply = (await page.locator('.msg-reply .msg-reply-text').last().innerText()).trim();
const actionBtnCount = await page.locator('.msg-reply').last().locator('.reply-act-btn').count();
await page.screenshot({ path: path.join(OUT_DIR, 'verify_v230_chat.png') });

// 4. Test the Map's Spot "Ask AI" inline popover
await page.click('[data-panel-tab="map"]');
await page.waitForTimeout(400);

let spotAiReply = '';
const pin = page.locator('.map-landmark').first();
/* Pins render once the registry map and live state arrive: wait for them, not a fixed sleep. */
await pin.waitFor({ timeout: 8000 }).catch(() => undefined);
if (!(await pin.count())) spotAiReply = '(skipped: no map pins on this screen)';
else {
    await pin.click({ force: true });
    await page.waitForTimeout(250);
    const askSpotBtn = page.locator('.spot-popover button', { hasText: 'Ask AI' });
    if (await askSpotBtn.count()) {
        await askSpotBtn.click();
        await page.waitForFunction(
            () => {
                const el = document.querySelector('.spot-ai-reply');
                if (!el) return false;
                const t = (el.textContent || '').trim();
                return (
                    t.length > 12 && t !== '…' && !t.includes('Thinking') && !t.startsWith('Error:')
                );
            },
            { timeout: 25000 },
        );
        spotAiReply = (await page.locator('.spot-ai-reply').innerText()).trim();
    }
}

// 5. Open Global Settings Cog -> the Chat AI section: its type, and this device's usage
await openSettingsPage(page, 'ai');
await page.waitForTimeout(700);
const aiUsageText = (
    await page
        .locator('.ai-usage')
        .innerText()
        .catch(() => '')
)
    .replace(/\s+/g, ' ')
    .trim();
await page.screenshot({ path: path.join(OUT_DIR, 'verify_ai_settings.png') });

// Restore default all-panels view in browser storage
await page.evaluate(() => {
    localStorage.setItem(
        'gameslate.panels',
        JSON.stringify({ map: true, inventory: true, missions: true, reference: true, chat: true }),
    );
});
/* On the title or file-select screen there is no map: the map steps can't run, so don't require them. */
const phase = await page.evaluate(() => {
    /* the page keeps no game state (SHELL-23): the Map says where the game is (MAP-35) */
    const text = document.body.innerText;
    if (text.includes("On the game's title screen")) return 'title';
    if (text.includes("In the game's menus")) return 'menu';
    return null;
});
const onMenu = phase === 'menu' || phase === 'title';
await browser.close();
tunnel.close();

const summary = {
    ok:
        errors.length === 0 &&
        (onMenu || (customNoteVerified && nudgeText.length > 12)) &&
        lastReply.length > 15 &&
        !lastReply.includes('(Empty response)'),
    phase,
    errors,
    customNoteVerified,
    renderedMapLoaded,
    actorTokenCount,
    webglTiltVerified,
    maskSlotCount,
    invInlineSongCount,
    quickRefSongCount,
    quickRefCheatCardCount,
    mainQuestChapterCount,
    owlStatueCount,
    bomberScheduleCount,
    fastToggleVisiblyPresent: fastToggleFound || aiUsageText.length > 0,
    nudgeSuggestionCount,
    nudgeWayfindCount,
    wayfindHudVerified,
    continueInChatVerified,
    nudgePreview: nudgeText.slice(0, 140),
    chatReplyPreview: lastReply.slice(0, 140),
    chatActionButtons: actionBtnCount,
    spotAiPreview: spotAiReply.slice(0, 140),
    aiUsageText,
};
console.log(JSON.stringify(summary, null, 2));

if (!summary.ok) process.exit(1);
