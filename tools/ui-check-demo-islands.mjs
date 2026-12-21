/**
 * The demo's loading in islands, on a slowed network (docs/specs/demo-page.md, DEMO-32, DEMO-34,
 * DEMO-37; map.md, MAP-45, MAP-51 to MAP-53): the page is opened with Chromium's own throughput limit, so the files
 * arrive over seconds and the map builds for tens of seconds, and what it shows is sampled as it
 * loads. It fails when a download's bytes or the map's count do not rise, when the loading list is
 * not in the first screen, when the app waits for the map, when the player's level is not drawn
 * before the build ends (MAP-51, MAP-52), when the notification area's "Building maps: N of M" does
 * not count up or is not the only count in the app (MAP-53), or when Inventory has pictures before
 * they are built (or none after). Run by tools/ui-check-demo-page.mjs.
 */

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
    await page.click('[data-panel-tab="inventory"]');
    await page.waitForTimeout(500);
    const inventory = await page.evaluate(() => ({
        values: document.querySelectorAll('#app main .counter-val').length,
        names: document.querySelectorAll('#app main .mm-mask-fallback').length,
        pictures: document.querySelectorAll('#app main img').length,
        mapBuilding:
            document.querySelector('[data-step=map]')?.getAttribute('data-state') === 'working',
    }));
    await page.click('[data-panel-tab="map"]');
    return inventory;
}

/* Samples the page from its reload until the loading list goes (every step settled) */
async function sampleLoad(page) {
    const seen = [];
    let inventory = null;
    const started = Date.now();
    while (Date.now() - started < BUILD_MS) {
        const now = await sample(page).catch(() => null);
        if (now) seen.push(now);
        /* once the engine runs and while the map still builds */
        if (now && inventory === null && now.steps.engine === 'done' && now.steps.map === 'working')
            inventory = await readInventory(page);
        const listGone = now?.listBottom === null && seen.some(s => s.listBottom !== null);
        if (now?.steps.map === 'failed' || listGone) break;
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

/* DEMO-32, DEMO-37, MAP-51 to MAP-53: what the samples show while it loads */
function expectIslands(seen, inventory, expect) {
    const last = seen.at(-1);
    const lastListed = seen.findLast(s => s.listBottom !== null);
    expect(
        last?.listBottom === null && lastListed?.steps.map !== 'failed',
        `DEMO-37: the map was not built (${JSON.stringify(lastListed?.steps)})`,
    );
    /* six steps, the list in the first screen whenever it is there */
    const shown = seen.filter(s => s.listBottom !== null);
    const off = shown.find(s => s.listMax !== '6' || s.listBottom > 900);
    expect(
        shown.length > 0 && off === undefined,
        `DEMO-32: the loading list is not six steps in the first screen (${JSON.stringify(off ?? 'never shown')})`,
    );
    /* the app is there while the engine and the map are still to come */
    const early = ['waiting', 'working'];
    expect(
        seen.some(s => s.app && early.includes(s.steps.engine) && early.includes(s.steps.map)),
        'DEMO-37: the app waited (it was not on the page before the engine ran and the map was built)',
    );
    /* the notification area counted up (MAP-53) ... */
    const counts = rising(seen.map(s => s.built).filter(v => v !== null));
    expect(
        counts.length >= 2,
        `MAP-53: the notification area did not show "Building maps: N of M" counting up (${counts.join(', ')})`,
    );
    /* ... and was the only count the app held (the loading list's own row is #132's) */
    const most = Math.max(0, ...seen.map(s => s.counts));
    expect(most === 1, `MAP-53: the app held ${most} build counts, not one`);
    /* the player's level was drawn while the rest still built (MAP-51, MAP-52) */
    const drawnEarly = seen.find(s => s.drawn && s.built !== null && s.built < s.builtOf);
    expect(
        drawnEarly !== undefined,
        `MAP-52: no level was drawn before the build ended (the Map drew at ${seen.find(s => s.drawn)?.built ?? 'no count'} of ${seen.find(s => s.drawn)?.builtOf ?? '?'})`,
    );
    const inv = inventory ?? { mapBuilding: false, values: 0, names: 0, pictures: -1 };
    expect(
        inv.mapBuilding && inv.values > 0 && inv.names > 0 && inv.pictures === 0,
        `DEMO-37: during the build Inventory did not show live values and names with no pictures (${JSON.stringify(inventory)})`,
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
    await page.reload();
    const { seen, inventory } = await sampleLoad(page);
    await throttle(cdp, false);
    expectBytesRising(seen, expect);
    expectIslands(seen, inventory, expect);
    /* after the build, the pictures and the map come in place */
    await page.click('[data-panel-tab="inventory"]');
    expect(
        await appears(page, () => document.querySelectorAll('#app main img').length > 0),
        'DEMO-37: after the build Inventory still has no pictures',
    );
    await page.click('[data-panel-tab="map"]');
    expect(
        await appears(page, () => document.querySelector('#app .map-stage') !== null),
        'DEMO-37: after the build the Map does not show the map',
    );
}
