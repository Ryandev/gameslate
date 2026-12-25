/*
 * Opens every tab of a demo game over and over with the page slowed, for #562 (`ui:demo`'s
 * "Inventory tab didn't open"). A throwaway probe, not a check and no baseline: nothing is saved.
 *
 *   node tools/ui-slowed-tabs.mjs [game] [runs] [engine]
 *     game    demo game id (default 2ship2harkinian)
 *     runs    reloads, each one clicking Inventory, Missions, Chat, Map while the page loads (default 10)
 *     engine  chromium (CPU throttled 6x through the DevTools protocol) or webkit (no throttle
 *             there: every WebSocket frame from the daemon and every pack/local-assets response is
 *             held back instead, WEBKIT_DELAY_MS, default 400)
 *
 * Prints each lost click (openPanel's console line) and, for a tab that opened and then left for
 * another, "MOVED": that one is the app's fault, a lost click is the check's.
 */
import { chromium, webkit } from 'playwright';
import { demoPort, startDemo, stopDemo } from './demo-daemon.mjs';
import { launchWebkit } from './demo-webkit.mjs';
import { openPanel } from './ui-check-nav.mjs';

const [game = '2ship2harkinian', runsArg = '10', engine = 'chromium'] = process.argv.slice(2);
const runs = Number(runsArg);
const delay = Number(process.env.WEBKIT_DELAY_MS ?? 400);
const port = await demoPort();
const demo = await startDemo(game, port);
const failures = [];

/* One tab: opened, then left alone, since one the app took back to another is the app's fault */
async function tryTab(page, label, run) {
    try {
        await openPanel(page, label);
        await page.waitForTimeout(1500);
        const now = await page.evaluate(
            () => document.querySelector('[aria-current="page"]')?.dataset.panelTab,
        );
        if (now !== label.toLowerCase()) failures.push(`run ${run}: MOVED off ${label} to ${now}`);
    } catch (err) {
        failures.push(`run ${run}: ${err.message}`);
    }
}
try {
    const browser = engine === 'webkit' ? await launchWebkit(webkit) : await chromium.launch();
    for (let run = 1; run <= runs; run++) {
        const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
        const page = await ctx.newPage();
        if (engine === 'webkit') {
            await page.route(/\/(api|local-assets)\//, async route => {
                await new Promise(r => setTimeout(r, delay));
                await route.continue();
            });
            await page.routeWebSocket(/.*/, ws => {
                const server = ws.connectToServer();
                server.onMessage(m => setTimeout(() => ws.send(m), delay));
                ws.onMessage(m => server.send(m));
            });
        } else {
            const cdp = await ctx.newCDPSession(page);
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
        }
        await page.goto(`http://localhost:${port}/`);
        await page.waitForSelector('[data-panel-tab]');
        for (const label of ['Inventory', 'Missions', 'Chat', 'Map'])
            await tryTab(page, label, run);
        await ctx.close();
    }
    await browser.close();
} finally {
    await stopDemo(demo, port);
}
console.log(
    failures.length ? failures.join('\n') : `${runs} runs, ${engine}: all tabs opened and stayed`,
);
process.exitCode = failures.length ? 1 : 0;
