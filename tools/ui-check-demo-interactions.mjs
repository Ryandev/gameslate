/* The demo page check's two interactive parts (DEMO-30, DEMO-31, MAP-42): the keyboard and the
 * map drag, in a real browser. They report through the check's own `expect` and `dumpPage`. */

import { contrast } from './css-colour.mjs';
import { coopReelShown } from './ui-check-demo-coop.mjs';
import { reelPickupsShown } from './ui-check-demo-pickups.mjs';

/* how long the map is given to be drawn, as in the check */
const MAP_MS = 180_000 + 30_000;
let expect = () => {};
let dumpPage = async () => {};
let failures = [];

export function configure(deps) {
    ({ expect, dumpPage, failures } = deps);
}

/* the map's own left/top, which is where a pan shows */
export const mapAt = page =>
    page.evaluate(() => {
        const vp = document.querySelector('.map-stage .map-viewport');
        return vp
            ? [parseFloat(vp.style.left), parseFloat(vp.style.top), parseFloat(vp.style.width)]
            : null;
    });

export const liveAttr = (page, name) =>
    page
        .getByTestId('live-status')
        .getAttribute(name, { timeout: 1000 })
        .catch(() => null);

/* DEMO-30: during a reel the app follows its marine on its level, and nothing starts a game */
async function reelFollowed(page) {
    /* a reel: the title screen's phase at a real level (Freedoom's first is on screen within the
     * first minute), with no input */
    const inReel = () =>
        page
            .waitForFunction(
                () => {
                    const line = document.querySelector('[data-testid=live-status]');
                    return (
                        line?.getAttribute('data-phase') === 'title' &&
                        (line.getAttribute('data-location') ?? 'title') !== 'title' &&
                        !/null/.test(line.getAttribute('data-position') ?? 'null')
                    );
                },
                undefined,
                { timeout: 120_000 },
            )
            .then(
                () => true,
                () => false,
            );
    /* DEMO-30 */
    expect(
        await inReel(),
        'DEMO-30: no attract reel was read (a level and a position on the title screen)',
    );
    const reelAt = await liveAttr(page, 'data-position');
    /* the app's map shows the marine: its player pin is drawn */
    const pinShown = await page
        .waitForFunction(
            () => {
                const pin = document.querySelector('#app .player-pin');
                return pin !== null && parseFloat(window.getComputedStyle(pin).opacity) > 0;
            },
            undefined,
            { timeout: 30000 },
        )
        .then(
            () => true,
            () => false,
        );
    /* DEMO-30 */
    expect(pinShown, "DEMO-30: during an attract reel the app's map shows no player");
    if (!pinShown) await dumpPage(page, 'reel-no-player');
    /* DEMO-38: the reel's monsters are on the map, live (the plugin from 0.10.0) */
    const monsters = await page
        .waitForFunction(
            () => document.querySelectorAll('#app .map-landmark.is-live-enemy').length > 0,
            undefined,
            { timeout: 30000 },
        )
        .then(
            () => true,
            () => false,
        );
    expect(monsters, "DEMO-38: during an attract reel the app's map shows none of its monsters");
    /* some seconds of readings later: the marine has moved, and no game has started by itself */
    const readings = Number(await liveAttr(page, 'data-readings'));
    await page
        .waitForFunction(
            n =>
                Number(
                    document
                        .querySelector('[data-testid=live-status]')
                        ?.getAttribute('data-readings'),
                ) >= n,
            readings + 12,
            { timeout: 30000 },
        )
        .catch(() => {});
    const later = {
        phase: await liveAttr(page, 'data-phase'),
        at: await liveAttr(page, 'data-position'),
    };
    /* DEMO-30 */
    expect(
        later.phase === 'title',
        `DEMO-30: before Start playing the game left its title screen (${later.phase})`,
    );
    /* DEMO-30: the app follows the reel's marine (a reel that ended put the title back: no position) */
    expect(
        later.at !== reelAt,
        `DEMO-30: during an attract reel the app's position did not move (${reelAt})`,
    );
    /* DEMO-30: a reel is not a game: the button still offers one */
    expect(
        (await page.getByTestId('start-playing').textContent()) === 'Start playing',
        'DEMO-30: during an attract reel the button does not say Start playing',
    );
}

/* DEMO-30: the engine starts on the title screen and plays its reels; the app follows a reel's
 * marine on the reel's level, still on the title screen's phase; nothing starts a game until Start
 * playing is pressed, then the app reads the first level */
export async function attractThenStart(page, { reels }) {
    await page.waitForFunction(
        () => document.querySelector('[data-testid=live-status]')?.getAttribute('data-phase'),
        undefined,
        { timeout: MAP_MS },
    );
    if (reels) {
        await reelFollowed(page);
        /* DEMO-42: the reel's pickups and kills are read as they happen */
        await reelPickupsShown(page, expect, dumpPage);
        /* DEMO-39: the reels run on to the co-op one before anything is pressed */
        await coopReelShown(page, expect, dumpPage);
    }
    await page.getByTestId('start-playing').click();
    await page
        .waitForFunction(
            () =>
                document.querySelector('[data-testid=live-status]')?.getAttribute('data-phase') !==
                    'title' &&
                document
                    .querySelector('[data-testid=live-status]')
                    ?.getAttribute('data-location') === 'freedoom1.e1m1',
            undefined,
            { timeout: 60000 },
        )
        .catch(() => {});
    expect(
        (await liveAttr(page, 'data-location')) === 'freedoom1.e1m1',
        `DEMO-30: after Start playing the app does not read the first level (${await liveAttr(page, 'data-location')})`,
    );
    /* "Playing" is a status to read, not a faded control (#86's UI review) */
    const playing = await page.getByTestId('start-playing').evaluate(el => {
        const s = window.getComputedStyle(el);
        return {
            text: el.textContent,
            ink: s.color,
            ground: s.backgroundColor,
            opacity: s.opacity,
        };
    });
    /* DEMO-30 */
    expect(
        playing.text === 'Playing' &&
            playing.opacity === '1' &&
            contrast(playing.ink, playing.ground) >= 4.5,
        `DEMO-30: the button in a level is not a readable "Playing" (${JSON.stringify(playing)})`,
    );
}

/* DEMO-31: a click on the game takes the keyboard, W moves the player (the app's reading moves),
 * a click outside gives it back */
export async function keyboardMovesPlayer(page) {
    const hint = () => page.getByTestId('keyboard-hint').getAttribute('data-focused');
    /* the frame says so a moment after the focus moves, and a runner is slow */
    const becomes = value =>
        page
            .waitForFunction(
                v =>
                    document
                        .querySelector('[data-testid=keyboard-hint]')
                        ?.getAttribute('data-focused') === v,
                value,
                { timeout: 5000 },
            )
            .then(
                () => true,
                () => false,
            );
    /* Start playing put the keyboard on the game (no second click needed) */
    expect(await becomes('true'), 'DEMO-31: Start playing did not put the keyboard on the game');
    /* a click outside takes it back: a real click on bare page (the page blurs the frame itself, a
     * browser does not move the focus out of a frame for a click on something that cannot take it);
     * nothing here holds the pointer for the game: a click outside is a click on the page */
    await page.getByRole('heading', { level: 1 }).click();
    expect(await becomes('false'), 'DEMO-31: a click outside did not give the keyboard back');
    expect(
        (await hint()) === 'false',
        'DEMO-31: the keyboard is on the game after a click outside',
    );
    /* a real click into the frame, near its top-left corner (the canvas fills the frame's width) */
    await page.locator('iframe.demo-engine-frame').click({ position: { x: 60, y: 40 } });
    expect(await becomes('true'), 'DEMO-31: a click on the game did not take the keyboard');
    /* and the game did not lock the pointer (a lock sends the next click to the frame, so the
     * click outside below would never reach the page) */
    const locked = await page.evaluate(() => {
        const d = document.querySelector('iframe.demo-engine-frame')?.contentDocument;
        return d?.pointerLockElement?.tagName ?? null;
    });
    expect(locked === null, `DEMO-31: a click on the game locked the pointer (${locked})`);
    await mouseDoesNotTurn(page);
    const before = await liveAttr(page, 'data-position');
    await page.keyboard.down('w');
    await page.waitForTimeout(1500);
    await page.keyboard.up('w');
    await page.waitForTimeout(1500);
    const after = await liveAttr(page, 'data-position');
    const distance = (a, b) => {
        const [ax, ay] = (a ?? 'NaN,NaN').split(',').map(Number);
        const [bx, by] = (b ?? 'NaN,NaN').split(',').map(Number);
        return Math.hypot(bx - ax, by - ay);
    };
    /* a second and a half of W is a walk of several hundred units: far more than a nudge */
    expect(
        distance(before, after) > 100,
        `DEMO-31: W did not walk the player (${before} -> ${after})`,
    );
    /* and the key let go: once it has coasted to a stop, the player stands still */
    await page.waitForTimeout(800);
    const later = await liveAttr(page, 'data-position');
    expect(
        distance(after, later) < 5,
        `DEMO-31: the player kept walking after W was let go (${after} -> ${later})`,
    );
    /* a click on the game takes the keyboard again */
    await page.locator('iframe.demo-engine-frame').click({ position: { x: 60, y: 40 } });
    expect(await becomes('true'), 'DEMO-31: a click on the game did not take the keyboard');
    await page.getByRole('heading', { level: 1 }).click();
    const gaveBack = await becomes('false');
    const holder = await page.evaluate(() => {
        const d = document.querySelector('iframe.demo-engine-frame')?.contentDocument;
        return {
            top: document.activeElement?.tagName,
            inner: d?.activeElement?.tagName,
            innerHasFocus: d?.hasFocus(),
            lock: d?.pointerLockElement?.tagName ?? null,
        };
    });
    expect(
        gaveBack,
        `DEMO-31: a second click outside did not give the keyboard back (${JSON.stringify(holder)})`,
    );
}

/* DEMO-38: Missions shows the level's guide, built in the page from the game's own file: the
 * level's exit is a row */
export async function levelGuideShown(page) {
    await page.click('[data-panel-tab="missions"]');
    const guide = await page
        .getByText(/^Reach the exit/)
        .first()
        .waitFor({ timeout: 15000 })
        .then(
            () => true,
            () => false,
        );
    expect(guide, 'DEMO-38: Missions has no "Reach the exit" row on the first level');
    if (!guide) await dumpPage(page, 'no-level-guide');
    await page.click('[data-panel-tab="map"]');
}

/* DEMO-40: Ref lists Freedoom's monsters, built in the page from the game's own file, by
 * Freedoom's names (never Doom's), each with its picture. The demo shows everything (DEMO-27), so
 * every entry is named. */
export async function monstersShown(page) {
    const tab = page.locator('[data-panel-tab="reference"]');
    const offered = await tab.waitFor({ timeout: 15000 }).then(
        () => true,
        () => false,
    );
    expect(offered, 'DEMO-40: the app offers no Ref tab once the map is built');
    if (!offered) {
        await dumpPage(page, 'no-ref-tab');
        return;
    }
    await tab.click();
    await page.locator('.ref-bar-entry', { hasText: 'Monsters' }).click();
    const listed = await page
        .locator('.actor-entry .guide-entry-title, .actor-entry .actor-tile-name', {
            hasText: /^Serpentipede$/,
        })
        .waitFor({ timeout: 15000 })
        .then(
            () => true,
            () => false,
        );
    const names = await page
        .locator('.actor-entry .guide-entry-title, .actor-entry .actor-tile-name')
        .allInnerTexts();
    expect(listed, `DEMO-40: Ref's Monsters has no Serpentipede (${JSON.stringify(names)})`);
    expect(
        !names.some(n => ['Imp', 'Zombieman', 'Demon', 'Cacodemon'].includes(n)),
        `DEMO-40: Ref's Monsters shows Doom's names on Freedoom (${JSON.stringify(names)})`,
    );
    const pictures = await page
        .waitForFunction(
            () => {
                const thumbs = [...document.querySelectorAll('.actor-entry img.actor-thumb')];
                return (
                    thumbs.length > 0 && thumbs.every(img => img.complete && img.naturalWidth > 0)
                );
            },
            undefined,
            { timeout: 15000 },
        )
        .then(
            () => true,
            () => false,
        );
    expect(pictures, "DEMO-40: Ref's monsters have no pictures, or one didn't load");
    if (!listed || !pictures) await dumpPage(page, 'ref-monsters');
    await page.click('[data-panel-tab="map"]');
}

/* DEMO-31: the game is played with the keyboard only: with the keyboard on the game, a mouse
 * sweep over it leaves the player facing the same way (the heading the app reads), and the
 * engine never asked to lock the pointer */
async function mouseDoesNotTurn(page) {
    const box = await page.locator('iframe.demo-engine-frame').boundingBox();
    if (!box) {
        expect(false, 'DEMO-31: no game frame to sweep the mouse over');
        return;
    }
    await page.waitForTimeout(500);
    const before = await liveAttr(page, 'data-heading');
    const y = box.y + box.height / 2;
    for (const x of [0.2, 0.9, 0.1, 0.8, 0.3]) {
        await page.mouse.move(box.x + box.width * x, y, { steps: 12 });
    }
    await page.waitForTimeout(1000);
    const after = await liveAttr(page, 'data-heading');
    expect(
        before !== null && before !== '' && before === after,
        `DEMO-31: a mouse sweep over the game turned the player (heading ${before} -> ${after})`,
    );
    const asks = await page.evaluate(() => {
        const w = document.querySelector('iframe.demo-engine-frame')?.contentWindow;
        const count = w ? Reflect.get(w, 'gameslatePointerLockAsks') : undefined;
        return typeof count === 'function' ? count() : null;
    });
    expect(asks === 0, `DEMO-31: the engine asked to lock the pointer (${asks} times)`);
}

export async function zoomUntilItHolds(page, mapStage) {
    /* the app's camera goes back to fit only when the place changes (Start moves the game from its
     * title screen into the level, before this runs): press, and see the zoom hold */
    const fitted = (await mapAt(page))?.[2] ?? 0;
    /* + on the map (MAP-43: the tools have no zoom buttons), sent in the page: the map can be off
     * the window's edge on some layouts, and the key in the page is the same press */
    const tried = [];
    for (let attempt = 0; attempt < 6; attempt++) {
        for (let i = 0; i < 3; i++)
            await mapStage.evaluate(el =>
                el.dispatchEvent(
                    new window.KeyboardEvent('keydown', {
                        key: '+',
                        bubbles: true,
                        cancelable: true,
                    }),
                ),
            );
        /* the zoom animates: wait for the width itself, not a fixed time */
        const held = await page
            .waitForFunction(
                ([min]) => {
                    const vp = document.querySelector('.map-stage .map-viewport');
                    return vp !== null && parseFloat(vp.style.width) > min;
                },
                [fitted * 1.5],
                { timeout: 3000 },
            )
            .then(
                () => true,
                () => false,
            );
        tried.push(`${(await mapAt(page))?.[2]}@${await liveAttr(page, 'data-readings')}`);
        if (held) break;
    }
    expect(
        ((await mapAt(page))?.[2] ?? 0) > fitted * 1.5,
        `MAP-42: the map did not zoom in (width from ${fitted}: ${tried.join(', ')})`,
    );
}

export async function dragMap(page) {
    /* zoomed in (the whole map fits at 1x, so there is nothing to pan until then) */
    await zoomUntilItHolds(page, page.locator('.map-stage'));
    /* the app is below the game in the page: bring its map into the window to use the mouse on it */
    await page.locator('.map-stage').scrollIntoViewIfNeeded();
    const marker = await page.evaluate(() => {
        const stage = document.querySelector('.map-stage')?.getBoundingClientRect();
        if (!stage) return null;
        for (const el of document.querySelectorAll('.map-stage .map-landmark')) {
            const r = el.getBoundingClientRect();
            const x = r.x + r.width / 2;
            const y = r.y + r.height / 2;
            const inside =
                x > stage.x + 60 &&
                x < Math.min(stage.right, window.innerWidth) - 60 &&
                y > Math.max(stage.y, 0) + 120 &&
                y < Math.min(stage.bottom, window.innerHeight) - 120;
            if (inside && document.elementFromPoint(x, y)?.closest('.map-landmark') === el)
                return { x, y };
        }
        return null;
    });
    const zoomed = await mapAt(page);
    expect(
        marker !== null,
        `MAP-42: no marker on the zoomed map to drag from (map at ${JSON.stringify(zoomed)})`,
    );
    if (!marker) return dumpPage(page, 'no-marker');
    const before = await mapAt(page);
    await page.mouse.move(marker.x, marker.y);
    await page.mouse.down();
    await page.mouse.move(marker.x + 60, marker.y + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    const after = await mapAt(page);
    expect(
        /* it moved the way the mouse went, by about as much (the map's own limits may hold it back) */
        before && after && after[0] - before[0] > 30 && after[1] - before[1] > 20,
        `MAP-42: a mouse drag from a marker did not move the map (${JSON.stringify([before, after])})`,
    );
    if (failures.length > 0) await dumpPage(page, 'drag');
}
