/*
 * The demo's screens in fresh browsers, before ui-check-demo.mjs's own run (which ends by quitting
 * the game): slot shapes at iPad size in Chrome and WebKit, a place's long floor list at phone and
 * iPad sizes in both, Report a problem's Copy on localhost and over plain http in both, the
 * approved screenshots. checkShellScreens is what no game changes, once a run: Settings →
 * Uninstall Mabel's cover, a refused pairing link's banner, a plugin's own words in About's
 * problem list, the line a plugin's failed read puts under the tabs, and the landing page's
 * checking line (ui-check-landing.mjs, which needs no game).
 */

import { checkMapPinch } from './ui-check-map-pinch.mjs';
import { checkMapCloseUp } from './ui-check-map-closeup.mjs';
import { checkMapNoMap } from './ui-check-map-no-map.mjs';
import { checkMapRoom } from './ui-check-map-room.mjs';
import { DEMO_LOCAL_ASSETS } from './demo-games.mjs';
import path from 'node:path';
import { checkBaselines } from './ui-baselines.mjs';
import { checkSlotGeometry } from './ui-check-slots.mjs';
import { checkRefRows } from './ui-check-ref-rows.mjs';
import { checkPad } from './ui-check-pad.mjs';
import { checkFloorList } from './ui-check-floors.mjs';
import { checkTwoScreens } from './ui-check-two-screens.mjs';
import { checkPluginWords, checkReportCopies } from './ui-check-reports.mjs';
import { checkUninstallCovers } from './ui-check-uninstall.mjs';
import { checkPairingRefused } from './ui-check-pairing-refused.mjs';
import { checkLanding } from './ui-check-landing.mjs';
import { tapFailures } from './missions-taps.mjs';
import { plateFailures } from './place-plate.mjs';
import { rowPinFailures } from './row-pins.mjs';
import { checkReadingStopped } from './ui-check-reading-stopped.mjs';
import { checkUnsupportedVersion } from './ui-check-unsupported-version.mjs';

/* games whose pages draw slots, checked at iPad size in both engines (ITEMS-06) */
const SLOT_GAMES = new Set(['2ship2harkinian', 'ship-of-harkinian']);

const gameReady = game => page =>
    page.waitForFunction(gid => localStorage.getItem('mabel.lastGameId') === gid, game);

/* the demo's frames come every 200 ms; a few land before a held shot */
const FRAMES_TO_LAND_MS = 800;

/* The demo held at one moment (demo-session.mjs, SIGUSR2) for the approved screenshots, then let
 * walk again for the live checks after. */
async function held(demo, check) {
    demo.kill('SIGUSR2');
    await new Promise(r => setTimeout(r, FRAMES_TO_LAND_MS));
    try {
        await check();
    } finally {
        demo.kill('SIGUSR2');
    }
}

export const checkScreens = (demo, rest) => held(demo, () => checkGameScreens(rest));
export const checkShellScreens = (demo, rest) => held(demo, () => checkShell(rest));

async function checkGameScreens({ browser, safari, game, port, expect, root, outDir }) {
    const url = `http://localhost:${port}/`;
    const ready = gameReady(game);
    await checkBaselines({
        browser,
        game,
        url,
        ready,
        expect,
        dir: path.join(root, 'tests/ui-baselines'),
        approve: process.env.MABEL_APPROVE_BASELINES === '1',
        outDir,
    });
    for (const [engine, b] of [
        ['chrome', browser],
        ['webkit', safari],
    ]) {
        if (SLOT_GAMES.has(game))
            await checkSlotGeometry({ browser: b, engine, game, url, ready, expect, outDir });
        await checkRefRows({ browser: b, engine, game, url, ready, expect });
        await checkPad({ browser: b, engine, game, url, ready, expect });
        await checkMapPinch({ browser: b, engine, game, url, ready, expect });
        await checkMapCloseUp({ browser: b, engine, game, url, expect });
        await checkMapNoMap({ browser: b, engine, game, url, expect });
        if (game in DEMO_LOCAL_ASSETS)
            await checkMapRoom({ browser: b, engine, game, url, ready, expect });
        await checkFloorList({ browser: b, engine, game, url, ready, expect, outDir });
        await checkTwoScreens({ browser: b, engine, game, url, ready, expect });
        await checkReportCopies({ browser: b, engine, game, url, expect });
    }
}

/* the uninstall cover, a refused pairing link and the rest here don't depend on the game */
async function checkShell({ browser, safari, game, tabs, port, expect, root, outDir }) {
    const url = `http://localhost:${port}/`;
    await checkUninstallCovers({ chrome: browser, webkit: safari }, port, expect);
    await checkPairingRefused({ chrome: browser, webkit: safari }, port, expect);
    await checkLanding({ chrome: browser.raw, webkit: safari.raw }, { expect, outDir });
    /* Chromium's half runs by itself; a remote demo reaches WebKit only through this browser */
    const plate = await plateFailures(safari.raw, 'webkit');
    expect("a long place name's plate, webkit", plate.length === 0, plate.join('; '));
    const taps = await tapFailures(safari.raw, 'webkit');
    expect('taps on Missions, webkit', taps.length === 0, taps.join('; '));
    const rows = await rowPinFailures(safari.raw, 'webkit');
    expect("a row's Show on map, webkit", rows.length === 0, rows.join('; '));
    for (const [engine, b] of [
        ['chrome', browser],
        ['webkit', safari],
    ]) {
        await checkPluginWords({ browser: b, engine, game, url, expect });
        await checkReadingStopped({ browser: b, engine, game, tabs, url, root, expect, outDir });
        await checkUnsupportedVersion({ browser: b, engine, game, url, expect, outDir });
    }
}
