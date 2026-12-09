/*
 * The demo's screens in fresh browsers, before ui-check-demo.mjs's own run (which ends by quitting
 * the game): slot shapes at iPad size in Chrome and WebKit, and the approved screenshots.
 */

import path from 'node:path';
import { checkBaselines } from './ui-baselines.mjs';
import { checkSlotGeometry } from './ui-check-slots.mjs';

/* games whose pages draw slots, checked at iPad size in both engines (ITEMS-06) */
const SLOT_GAMES = new Set(['2ship2harkinian', 'ship-of-harkinian']);

const gameReady = game => page =>
    page.waitForFunction(gid => localStorage.getItem('gameslate.lastGameId') === gid, game, {
        timeout: 15000,
    });

export async function checkScreens({ browser, safari, game, port, token, expect, root, outDir }) {
    const url = `http://localhost:${port}/#token=${token}`;
    const ready = gameReady(game);
    await checkBaselines({
        browser,
        game,
        url,
        ready,
        expect,
        dir: path.join(root, 'tests/ui-baselines'),
        approve: process.env.GAMESLATE_APPROVE_BASELINES === '1',
        outDir,
    });
    if (!SLOT_GAMES.has(game)) return;
    for (const [engine, b] of [
        ['chrome', browser],
        ['webkit', safari],
    ])
        await checkSlotGeometry({ browser: b, engine, game, url, ready, expect, outDir });
}
