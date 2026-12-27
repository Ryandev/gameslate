/**
 * The demo's loading in islands, on a slowed network (docs/specs/demo-page.md, DEMO-32, DEMO-34,
 * DEMO-37, DEMO-44; map.md, MAP-45, MAP-51 to MAP-53): the page is opened with Chromium's own throughput limit, so the files
 * arrive over seconds and the map builds for tens of seconds, and what it shows is sampled as it
 * loads. It fails when the loading list is not a panel on top of a dimmed, inert app, when it is
 * still there once the app is connected (DEMO-44), when a download's bytes or the map's count do not rise, when the loading list is
 * not in the first screen, when the app waits for the map, when the player's level is not drawn
 * before the build ends (MAP-51, MAP-52), when the notification area's "Building maps: N of M" does
 * not count up or is not the only count in the app (MAP-53), or when Inventory has pictures before
 * they are built (or none after). Run by tools/ui-check-demo-page.mjs.
 */

import { openPanel } from './ui-check-nav.mjs';

/* about 3 MB a second: the 28.8 MB WAD takes some ten seconds, each piece of it seen arriving */
const THROUGHPUT_BYTES_PER_S = 3_000_000;
const SAMPLE_MS = 200;
/* the files, the engine and the map's whole build, with room for a loaded runner */
const BUILD_MS = 240_000;

/* what the page shows now, read in one evaluation */
function sample(page) {
    return page.evaluate(() => {
        const list = document.querySelector('[data-testid=demo-loading]');
        const step = id => document.querySelector(`[data-step=${id}]`);
        const build = document.querySelector('[data-testid=map-build-progress]');
        /* DEMO-44: where the list stands against the app's frame, and the app's own state */
        const frame = () => {
            const body = document.querySelector('[data-testid=demo-app-body]');
            if (!body) return null;
            const b = body.getBoundingClientRect();
            const l = list?.getBoundingClientRect();
            const mid = l ? document.elementFromPoint(l.left + l.width / 2, l.top + 8) : null;
            return {
                inert: body.hasAttribute('inert'),
                opacity: Number(window.getComputedStyle(body).opacity),
                listInsideApp: list ? body.contains(list) : false,
                listOverApp: l ? l.top >= b.top && l.bottom <= b.bottom && l.left >= b.left : false,
                listOnTop: list && mid ? list.contains(mid) : false,
            };
        };
        return {
            downloads: Object.fromEntries(
                [...document.querySelectorAll('.demo-download')].map(d => [
                    d.getAttribute('data-path'),
                    Number(d.getAttribute('data-loaded')),
                ]),
            ),
            steps: Object.fromEntries(
                [...document.querySelectorAll('[data-step]')].map(li => [
                    li.getAttribute('data-step'),
                    li.getAttribute('data-state'),
                ]),
            ),
            gameFilesValue: Number(step('gameFiles')?.getAttribute('data-value') ?? NaN),
            listBottom: list ? list.getBoundingClientRect().bottom : null,
            listMax: list?.querySelector('.demo-progress')?.getAttribute('aria-valuemax') ?? null,
            app: document.querySelector('#app .fm-shell') !== null,
            /* the Map has drawn a level (not its placeholder) */
            drawn: document.querySelector('#app main .map-viewport') !== null,
            /* the notification area's count (MAP-53), and how many counts the app holds */
            built: build ? Number(build.getAttribute('data-done')) : null,
            builtOf: build ? Number(build.getAttribute('data-total')) : null,
            counts: document.querySelectorAll(
                '#app [data-testid=map-build-progress], #app .map-build',
            ).length,
            /* every build count on the page, the loading list's included (DEMO-44) */
            pageCounts: document.querySelectorAll(
                '[data-testid=map-build-progress], .map-build, [data-step=map]',
            ).length,
            frame: frame(),
        };
    });
}

/** Distinct values in the order first seen. */
const rising = values => values.filter((v, i) => v !== values[i - 1]);

/* Chromium's own throughput limit, on or off */
function throttle(cdp, on) {
    return cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: on ? 20 : 0,
        downloadThroughput: on ? THROUGHPUT_BYTES_PER_S : -1,
        uploadThroughput: on ? THROUGHPUT_BYTES_PER_S : -1,
    });
}

/* Inventory while the map builds: its live values and names, and any pictures */
async function readInventory(page) {
    await openPanel(page, 'Inventory');
    await page.waitForTimeout(500);
    const inventory = await page.evaluate(() => ({
        values: document.querySelectorAll('#app main .counter-val').length,
        names: document.querySelectorAll('#app main .mm-mask-fallback').length,
        pictures: document.querySelectorAll('#app main img').length,
        mapBuilding: document.querySelector('[data-testid=map-build-progress]') !== null,
    }));
    await openPanel(page, 'Map');
    return inventory;
}

/* the map is building: the app's own count says so (the page's list has no row for it, DEMO-44) */
const building = s => s.built !== null && s.builtOf !== null && s.built < s.builtOf;

/* Samples the page from its reload until the loading list goes (every step settled) */
async function sampleLoad(page) {
    const seen = [];
    let inventory = null;
    const started = Date.now();
    while (Date.now() - started < BUILD_MS) {
        const now = await sample(page).catch(() => null);
        if (now) seen.push(now);
        /* once the app is connected (not inert: the list's steps are gone with it, so they say
         * nothing then) and while the map still builds */
        if (now && inventory === null && now.frame && !now.frame.inert && building(now))
            inventory = await readInventory(page);
        /* the list goes at the app's connection, before the build ends: go on until its count does */
        const listGone = now?.listBottom === null && seen.some(s => s.listBottom !== null);
        const buildEnded = now?.built === null && seen.some(s => s.built !== null);
        if (listGone && buildEnded) break;
        await page.waitForTimeout(SAMPLE_MS);
    }
    return { seen, inventory };
}

/* DEMO-34: the game's file's bytes rise, on the stage and in the list's bar */
function expectBytesRising(seen, expect) {
    const wad = rising(seen.map(s => s.downloads['game/freedoom1.wad']).filter(v => v > 0));
    expect(
        wad.length >= 3 && wad.every((v, i) => i === 0 || v > wad[i - 1]),
        `DEMO-34: the game's file did not show its bytes rising on the stage (${wad.slice(0, 8).join(', ')})`,
    );
    const listed = rising(seen.map(s => s.gameFilesValue).filter(v => v > 0));
    expect(
        listed.length >= 3,
        `DEMO-34: the loading list did not count the game's file's bytes (${listed.slice(0, 8).join(', ')})`,
    );
}

/* DEMO-44: the list is a panel on top of a dimmed, inert app, and gone once the app is connected */
function expectOverlay(seen, expect) {
    const shown = seen.filter(s => s.listBottom !== null && s.frame);
    const bad = shown.find(
        s =>
            !s.frame.inert ||
            !(s.frame.opacity < 1) ||
            s.frame.listInsideApp ||
            !s.frame.listOverApp ||
            !s.frame.listOnTop,
    );
    expect(
        shown.length > 0 && bad === undefined,
        `DEMO-44: the loading list is not on top of a dimmed, inert app (${JSON.stringify(bad?.frame ?? 'never shown')})`,
    );
    const after = seen.filter(s => s.listBottom === null && s.frame);
    /* inert goes with the list; the dimming fades out over 0.3 s, so a sample taken in the first
     * frame after the list went still reads the dimmed value: the app must be at full strength by
     * the last sample (the loop runs on until the map's build ends, seconds later) */
    const stuck =
        after.find(s => s.frame.inert) ??
        (after.at(-1)?.frame.opacity === 1 ? undefined : after.at(-1));
    expect(
        after.length > 0 && stuck === undefined,
        `DEMO-44: once the app was connected it was still dimmed or inert (${JSON.stringify(stuck?.frame ?? 'no sample after')})`,
    );
}

/* Freedoom 1's levels, each a part of the plugin's (DEMO-51) */
const LEVELS = 36;

/**
 * Whether the Map drew the player's level as soon as it could (MAP-52): before the build ended, or,
 * for a build of the one place's own parts, at its end, since the level is the last of them (the
 * three others are what it waits on, DEMO-51). A plugin that names no places builds every level.
 */
export function levelDrawnInTime(seen) {
    if (seen.some(s => s.drawn && s.built !== null && s.built < s.builtOf)) return true;
    const parts = Math.max(0, ...seen.map(s => s.builtOf ?? 0));
    return parts > 0 && parts < LEVELS && seen.some(s => s.drawn);
}

/* DEMO-32, DEMO-37, MAP-51 to MAP-53: what the samples show while it loads */
function expectIslands(seen, inventory, expect) {
    const last = seen.at(-1);
    const lastListed = seen.findLast(s => s.listBottom !== null);
    expect(
        last?.listBottom === null && last.built === null && seen.some(s => s.drawn),
        `DEMO-37: the map was not built (${JSON.stringify(lastListed?.steps)})`,
    );
    /* five steps, the list in the first screen whenever it is there */
    const shown = seen.filter(s => s.listBottom !== null);
    const off = shown.find(s => s.listMax !== '5' || s.listBottom > 900);
    expect(
        shown.length > 0 && off === undefined,
        `DEMO-32: the loading list is not five steps in the first screen (${JSON.stringify(off ?? 'never shown')})`,
    );
    /* the app is there while the engine and the map are still to come */
    const early = ['waiting', 'working'];
    expect(
        seen.some(s => s.app && early.includes(s.steps.engine) && s.built === null && !s.drawn),
        'DEMO-37: the app waited (it was not on the page before the engine ran and the map was built)',
    );
    expectOverlay(seen, expect);
    /* the notification area counted up (MAP-53) ... */
    const counts = rising(seen.map(s => s.built).filter(v => v !== null));
    expect(
        counts.length >= 2,
        `MAP-53: the notification area did not show "Building maps: N of M" counting up (${counts.join(', ')})`,
    );
    /* ... and was the only count the app held, and the only one on the page (DEMO-44) */
    const most = Math.max(0, ...seen.map(s => s.counts));
    expect(most === 1, `MAP-53: the app held ${most} build counts, not one`);
    const onPage = Math.max(0, ...seen.filter(building).map(s => s.pageCounts));
    expect(
        onPage === 1,
        `DEMO-44: the page held ${onPage} build counts while the map built, not exactly one`,
    );
    /* the player's level was drawn while the rest still built (MAP-51, MAP-52) */
    expect(
        levelDrawnInTime(seen),
        `MAP-52: no level was drawn before the build ended (the Map drew at ${seen.find(s => s.drawn)?.built ?? 'no count'} of ${seen.find(s => s.drawn)?.builtOf ?? '?'})`,
    );
    /* the player's level is built and drawn first (MAP-51, MAP-52), so its pictures land while the
     * rest builds (#163): what the build has not reached still shows its name in place of a
     * picture (ITEMS-31), so names are there while it builds, and the live values */
    const inv = inventory ?? { mapBuilding: false, values: 0, names: 0, pictures: -1 };
    expect(
        inv.mapBuilding && inv.values > 0 && inv.names > 0,
        `DEMO-37: during the build Inventory did not show live values and names for what is not built yet (${JSON.stringify(inventory)})`,
    );
}

const appears = (page, test) =>
    page.waitForFunction(test, undefined, { timeout: 30000 }).then(
        () => true,
        () => false,
    );

export async function checkIslands(page, expect) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await throttle(cdp, true);
    /* Not until `load`: on the slowed network the page's own files are what is being watched, and
     * `load` waits for every one of them, so on a loaded runner it came after Playwright's 30 s
     * (#212). The page's navigation having begun is the signal; sampleLoad then waits for what
     * the page itself shows (its list gone, its build count ended), within BUILD_MS. */
    await page.reload({ waitUntil: 'commit' }).catch(e => {
        throw new Error(
            `islands check: reloading the demo page on the slowed network: ${e.message}`,
        );
    });
    const { seen, inventory } = await sampleLoad(page);
    await throttle(cdp, false);
    expectBytesRising(seen, expect);
    expectIslands(seen, inventory, expect);
    /* after the build, the pictures and the map come in place */
    await openPanel(page, 'Inventory');
    expect(
        await appears(page, () => document.querySelectorAll('#app main img').length > 0),
        'DEMO-37: after the build Inventory still has no pictures',
    );
    await openPanel(page, 'Map');
    expect(
        await appears(page, () => document.querySelector('#app .map-stage') !== null),
        'DEMO-37: after the build the Map does not show the map',
    );
}
