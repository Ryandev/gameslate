/* The demo page check's two interactive parts (DEMO-30, DEMO-31, MAP-42): the keyboard and the
 * map drag, in a real browser. They report through the check's own `expect` and `dumpPage`. */

/* how long the map is given to be drawn, as in the check */
const MAP_MS = 180_000 + 30_000;
let expect = () => {};
let dumpPage = async () => {};
let failures = [];
let engineBuilt = false;
let liveBuilt = false;

export function configure(deps) {
    ({ expect, dumpPage, failures, engineBuilt, liveBuilt } = deps);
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

/* DEMO-30: the engine starts on the title screen and plays its reels; nothing starts a game until
 * Start playing is pressed, then the app reads the first level */
export async function attractThenStart(page) {
    await page.waitForFunction(
        () => document.querySelector('[data-testid=live-status]')?.getAttribute('data-location'),
        undefined,
        { timeout: MAP_MS },
    );
    /* and still there some seconds of readings later: a game that starts late by itself is caught */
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
    expect(
        (await liveAttr(page, 'data-location')) === 'title',
        `DEMO-30: before Start playing the game is not at its title screen (${await liveAttr(page, 'data-location')})`,
    );
    await page.getByTestId('start-playing').click();
    await page
        .waitForFunction(
            () =>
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
}

/* The engine's frame holds the pointer on some browsers (it asks when a click lands on the game):
 * while it does, every mouse event goes to the frame and the page sees none. */
export async function givePointerBack(page) {
    for (const f of page.frames()) {
        /* and is not asked again: the engine's library asks on every click on the game, and a
         * browser that grants it would send the next click to the frame, not the page */
        await f
            .evaluate(() => {
                window.Element.prototype.requestPointerLock = () => {};
                document.exitPointerLock();
            })
            .catch(() => {});
    }
    /* it lets go a moment later, not at once */
    await page.waitForTimeout(500);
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
     * a browser that gave the engine the pointer sends no click to the page, so give that back */
    await givePointerBack(page);
    await page.getByRole('heading', { level: 1 }).click();
    expect(await becomes('false'), 'DEMO-31: a click outside did not give the keyboard back');
    expect(
        (await hint()) === 'false',
        'DEMO-31: the keyboard is on the game after a click outside',
    );
    /* a real click into the frame, near its top-left corner (the canvas fills the frame's width) */
    await page.locator('iframe.demo-engine-frame').click({ position: { x: 60, y: 40 } });
    expect(await becomes('true'), 'DEMO-31: a click on the game did not take the keyboard');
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

export async function zoomUntilItHolds(page, zoomIn) {
    /* the live line's first readings replace what the app holds and put its camera back: wait for
     * them, and press again until the zoom is seen to hold (a runner is slower than a laptop) */
    if (engineBuilt && liveBuilt) {
        await page
            .waitForFunction(
                () =>
                    Number(
                        document
                            .querySelector('[data-testid=live-status]')
                            ?.getAttribute('data-readings'),
                    ) >= 3,
                undefined,
                { timeout: 60000 },
            )
            .catch(() => {});
    }
    const fitted = (await mapAt(page))?.[2] ?? 0;
    /* pressed in the page, not with the pointer: on some layouts the stage is wider than the
     * window and the button is off its edge (the layout is its own matter) */
    const tried = [];
    for (let attempt = 0; attempt < 6; attempt++) {
        for (let i = 0; i < 3; i++) await zoomIn.evaluate(b => b.click());
        await page.waitForTimeout(400);
        const now = await mapAt(page);
        tried.push(`${now?.[2]}@${await liveAttr(page, 'data-readings')}`);
        if ((now?.[2] ?? 0) > fitted * 1.5) break;
    }
    expect(
        ((await mapAt(page))?.[2] ?? 0) > fitted * 1.5,
        `MAP-42: the map did not zoom in (width from ${fitted}: ${tried.join(', ')})`,
    );
}

export async function dragMap(page) {
    /* zoomed in (the whole map fits at 1x, so there is nothing to pan until then) */
    const zoomIn = page.getByRole('button', { name: /zoom in|^\+$/i }).last();
    await zoomUntilItHolds(page, zoomIn);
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
    await givePointerBack(page);
    await page.mouse.move(marker.x, marker.y);
    await page.mouse.down();
    await page.mouse.move(marker.x + 60, marker.y + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    const after = await mapAt(page);
    expect(
        before &&
            after &&
            Math.abs(after[0] - before[0] - 60) < 2 &&
            Math.abs(after[1] - before[1] - 40) < 2,
        `MAP-42: a mouse drag from a marker did not move the map (${JSON.stringify([before, after])})`,
    );
    if (failures.length > 0) await dumpPage(page, 'drag');
}
