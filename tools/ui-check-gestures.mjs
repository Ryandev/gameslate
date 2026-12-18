/**
 * ui:demo's map gesture checks: the map's own handlers (registered once on the stage), driven like
 * a user would. Each check was seen failing against a deliberately broken handler.
 */

import { openPanel } from './ui-check-nav.mjs';

/*
 * Taps a pin a player could tap: false, and no tap, when something else is on top at its centre
 * (the map's bars, a pop-up) or it's off the screen. Not a forced click: that lands on whatever is
 * on top, which hit Follow on every run and once Map panel options, whose pop-up then covered
 * "Clear route" (ui:demo timed out on it, 2026-12-18). Not Playwright's own click either: the pins
 * move with the player, so it never finds them still.
 */
export async function tapPin(pin) {
    const onTop = await pin.evaluate(el => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return top !== null && el.contains(top);
    });
    if (onTop) await pin.dispatchEvent('click');
    return onTop;
}

const viewportWidth = page =>
    page.$eval(
        '.map-viewport',
        el => parseFloat(el.style.width) || el.getBoundingClientRect().width,
    );
const viewportLeft = page => page.$eval('.map-viewport', el => parseFloat(el.style.left) || 0);

/** Mouse wheel zooms in; a zoomed map pans by dragging; the zoom-out button zooms back out. */
async function checkZoomAndPan(page, { cx, cy }, report) {
    const w0 = await viewportWidth(page);
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(200);
    const w1 = await viewportWidth(page);
    report(w1 > w0 * 1.1, `wheel did not zoom (${w0} -> ${w1})`);
    report((await page.locator('.map-stage.is-zoomed').count()) === 1, 'zoomed stage not marked');

    /* zoom in with the button first, so the drag check doesn't depend on the wheel */
    for (let i = 0; i < 3; i++) await page.click('button[aria-label="Zoom in"]');
    await page.waitForTimeout(150);
    const l0 = await viewportLeft(page);
    /* start on bare map: a press on a pin or live actor opens it instead of panning */
    const from = (await findEmptySpot(page)) ?? { x: cx, y: cy };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 20, { steps: 5 });
    await page.mouse.up();
    const l1 = await viewportLeft(page);
    report(Math.abs(l1 - l0) > 5, `drag did not pan (${l0} -> ${l1})`);

    const zoomed = await viewportWidth(page);
    for (let i = 0; i < 6; i++) await page.click('button[aria-label="Zoom out"]');
    await page.waitForTimeout(150);
    report((await viewportWidth(page)) < zoomed, 'zoom-out button did not zoom out');
}

/** Two-finger pinch with synthetic touch events, as Safari sends them. */
async function checkPinch(page, { cx, cy }, report) {
    const pinched = await page.evaluate(
        ({ cx, cy }) => {
            const el = document.querySelector('.map-stage');
            const vp = document.querySelector('.map-viewport');
            if (!el || !vp) return null;
            const before = vp.getBoundingClientRect().width;
            const touch = (id, x, y) =>
                new Touch({ identifier: id, target: el, clientX: x, clientY: y });
            const fire = (type, touches) =>
                el.dispatchEvent(
                    new TouchEvent(type, {
                        touches,
                        changedTouches: touches,
                        bubbles: true,
                        cancelable: true,
                    }),
                );
            fire('touchstart', [touch(1, cx - 40, cy), touch(2, cx + 40, cy)]);
            for (let d = 50; d <= 120; d += 10)
                fire('touchmove', [touch(1, cx - d, cy), touch(2, cx + d, cy)]);
            fire('touchend', []);
            return { before, after: vp.getBoundingClientRect().width };
        },
        { cx, cy },
    );
    report(
        Boolean(pinched) && pinched.after > pinched.before * 1.3,
        `pinch did not zoom (${JSON.stringify(pinched)})`,
    );
}

/* A point on the map with no pin, button or card under it (pins open their own card instead). */
function findEmptySpot(page) {
    return page.evaluate(() => {
        /* inside the drawn map (the viewport), not the letterbox around it */
        const stage = document.querySelector('.map-stage').getBoundingClientRect();
        const vp = document.querySelector('.map-viewport').getBoundingClientRect();
        const r = {
            left: Math.max(stage.left, vp.left),
            top: Math.max(stage.top, vp.top),
            right: Math.min(stage.right, vp.right),
            bottom: Math.min(stage.bottom, vp.bottom),
        };
        for (let fy = 0.15; fy <= 0.85; fy += 0.05) {
            for (let fx = 0.1; fx <= 0.9; fx += 0.05) {
                const x = r.left + (r.right - r.left) * fx;
                const y = r.top + (r.bottom - r.top) * fy;
                const hit = document.elementFromPoint(x, y);
                const blocked = hit?.closest(
                    'button, .map-landmark, .spot-popover, .panel-config-pop, .map-bar-bottom',
                );
                if (hit?.closest('.map-stage') && !blocked) return { x, y };
            }
        }
        return null;
    });
}

/* Synthetic touch on the stage; a lifted finger is in changedTouches but no longer in touches. */
/*
 * Both taps in one call, 80 ms apart by the page's own timer: the app takes a double-tap only
 * within 280 ms (useMapGestures' DOUBLE_TAP_MS), and four round trips from a loaded runner took
 * longer (ui:demo failed once on 2026-12-07, then passed on rerun).
 */
const doubleTapAt = (page, spot) =>
    page.evaluate(async spot => {
        const el = document.querySelector('.map-stage');
        const fire = type => {
            const t = [new Touch({ identifier: 3, target: el, clientX: spot.x, clientY: spot.y })];
            const init = { changedTouches: t, bubbles: true, cancelable: true };
            el.dispatchEvent(
                new TouchEvent(type, { ...init, touches: type === 'touchend' ? [] : t }),
            );
        };
        fire('touchstart');
        fire('touchend');
        const first = Date.now();
        await new Promise(resolve => setTimeout(resolve, 80));
        const gapMs = Date.now() - first;
        fire('touchstart');
        fire('touchend');
        return gapMs;
    }, spot);

/* the app's DOUBLE_TAP_MS (useMapGestures.ts): two taps further apart are two single taps */
const DOUBLE_TAP_MS = 280;

/* the zoom eases in: wait for it, with room for a loaded runner */
async function zoomedPast(page, width, timeoutMs = 3000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        if ((await viewportWidth(page)) > width) return true;
        await page.waitForTimeout(100);
    }
    return false;
}

const touchAt = (page, type, spot) =>
    page.evaluate(
        ({ type, spot }) => {
            const el = document.querySelector('.map-stage');
            const t = [new Touch({ identifier: 3, target: el, clientX: spot.x, clientY: spot.y })];
            const touches = type === 'touchend' ? [] : t;
            el.dispatchEvent(
                new TouchEvent(type, {
                    touches,
                    changedTouches: t,
                    bubbles: true,
                    cancelable: true,
                }),
            );
        },
        { type, spot },
    );

/*
 * Zoomed fully out and settled: the drawn map's width the same over three samples. A fixed wait
 * let a loaded runner pick the note spot while the zoom still eased, and the long-press then fell
 * outside the shrunk map (a note opens only inside it), failing once in three runs under load.
 */
async function zoomAllTheWayOut(page, timeoutMs = 5000) {
    for (let i = 0; i < 8; i++) await page.click('button[aria-label="Zoom out"]');
    const widths = [];
    for (const until = Date.now() + timeoutMs; Date.now() < until;) {
        widths.push(await viewportWidth(page));
        if (widths.length >= 3 && widths.slice(-3).every(w => w === widths.at(-1))) return;
        await page.waitForTimeout(150);
    }
    throw new Error(`the map's zoom never settled (${widths.slice(-3).join(', ')})`);
}

/* From an open note editor: a quick label, Save, the note's pin appears; Delete removes it. */
async function saveAndDeleteNote(page, report) {
    if (!(await page.locator('.note-quick-chip').count())) return;
    await page.click(".note-quick-chip:has-text('Come back')");
    await page.click("button[type='submit']:has-text('Save note')");
    await page.waitForTimeout(300);
    const pin = page.locator('.map-landmark.kind-note', { hasText: 'Come back' });
    report((await pin.count()) === 1, 'saved note has no pin on the map');
    if (!(await pin.count())) return;
    const tapped = await tapPin(pin);
    report(tapped, "saved note's pin is covered or off the map");
    if (!tapped) return;
    await page.click(".spot-popover button:has-text('Delete')");
    await page.waitForTimeout(300);
    report((await pin.count()) === 0, 'deleted note still on the map');
}

/**
 * On an empty spot: long-press (touch) and right-click (mouse) open the note editor, and a
 * double-tap zooms in.
 */
async function checkNoteGestures(page, report) {
    await zoomAllTheWayOut(page); // the pinch check leaves the map zoomed in
    const spot = await findEmptySpot(page);
    report(spot !== null, 'no empty map spot for the note gestures');
    if (!spot) return;
    const noteInput = page.locator('input[placeholder*="Need Hookshot"]');
    const closeNote = async () => {
        if (await noteInput.count()) await page.click('button[aria-label="Cancel note"]');
    };

    await touchAt(page, 'touchstart', spot);
    /* the editor opens while the finger is still down; wait for it (a busy runner can be slow) */
    await noteInput.waitFor({ timeout: 5000 }).catch(() => undefined);
    /*
     * Keep holding past the app's 650 ms tap suppression before lifting: the lift used to count as
     * a bare tap then and close the editor the press had opened, which a loaded runner's late
     * touchend hit at random (2026-12-14). Holding on purpose makes the check see it every time.
     */
    await page.waitForTimeout(1000);
    await touchAt(page, 'touchend', spot);
    /* MAP-18 */
    report((await noteInput.count()) === 1, 'long-press did not open the note editor');
    await saveAndDeleteNote(page, report);

    await page.mouse.click(spot.x, spot.y, { button: 'right' });
    await page.waitForTimeout(200);
    report((await noteInput.count()) === 1, 'right-click did not open the note editor');
    await closeNote();

    await page.waitForTimeout(700); // let the long-press tap suppression lapse
    const w0 = await viewportWidth(page);
    /*
     * A loaded runner can delay the 80 ms timer between the taps past the app's double-tap window,
     * and then it never sent a double-tap: send it again (failed once in a full verify, 2026-12-10,
     * not reproduced). Any other failure says the gap and widths, to tell a slow runner from the app.
     */
    let gapMs = await doubleTapAt(page, spot);
    for (let tries = 1; gapMs >= DOUBLE_TAP_MS && tries < 3; tries++) {
        await page.waitForTimeout(DOUBLE_TAP_MS * 2);
        gapMs = await doubleTapAt(page, spot);
    }
    const zoomed = await zoomedPast(page, w0 * 1.3);
    report(
        zoomed,
        `double-tap did not zoom in (taps ${Math.round(gapMs)} ms apart; map ${Math.round(w0)} px wide before, ${Math.round(await viewportWidth(page))} after)`,
    );
}

const markerPos = page =>
    page.$eval('.player-pin', el => ({
        left: el.style.left,
        top: el.style.top,
        opacity: el.style.opacity,
    }));
const walkedPoints = page =>
    page.$eval('polyline[stroke-dasharray="3 5"]', el => el.getAttribute('points') ?? '');
const routePath = page => page.$eval('path[stroke="#C83E2B"]', el => el.getAttribute('d') ?? '');

async function toggleMapOption(page, label) {
    await page.click('button[aria-label="map panel options" i]');
    await page.click(`.panel-config-pop .opt-row-btn:has-text("${label}")`);
    await page.click('.panel-config-pop button[aria-label="Close"]');
    await page.waitForTimeout(250);
}

async function checkActorToggles(page, report) {
    for (const [option, cls] of [
        ['NPCs', '.is-live-npc'],
        ['Enemies', '.is-live-enemy'],
    ]) {
        await toggleMapOption(page, option);
        report((await page.locator(cls).count()) === 0, `"${option}" off still shows ${cls}`);
        await toggleMapOption(page, option);
        report((await page.locator(cls).count()) === 1, `"${option}" back on did not show ${cls}`);
    }
}

/**
 * The map's animation loop: the player marker follows the live position (the demo walks in a
 * circle), the walked trail grows, and a route marked from a pin's card is drawn from the player.
 */
export async function checkLiveMarker(page, game, expect) {
    await openPanel(page, 'Map');
    if (!(await page.locator('.player-pin').count())) return;
    const report = (ok, msg) => expect(game, ok, msg);
    const a = await markerPos(page);
    const trailA = await walkedPoints(page).catch(() => '');
    await page.waitForTimeout(1500);
    const b = await markerPos(page);
    const trailB = await walkedPoints(page).catch(() => '');
    report(b.opacity === '1', `player marker hidden (opacity ${b.opacity})`);
    report(a.left !== b.left || a.top !== b.top, `player marker did not move (${a.left},${a.top})`);
    report(trailB.length > 0 && trailB !== trailA, 'walked trail not drawn or not growing');

    /* the whole map on screen, as a player would look for a pin: zoomed in (the pinch check
     * leaves it so), the pins this taps were off the 360 px screen or under the bars */
    await zoomAllTheWayOut(page);

    // Live actors streamed by the game (the MM demo streams one enemy and one NPC)
    for (const [cls, label] of [
        ['.is-live-enemy', 'Deku Baba'],
        ['.is-live-npc', 'Postman'],
    ]) {
        if (game !== '2ship2harkinian') break;
        const actor = page.locator(`.map-landmark${cls}`, { hasText: label });
        report((await actor.count()) === 1, `live actor ${label} not on the map`);
        if (!(await actor.count())) continue;
        const tapped = await tapPin(actor);
        report(tapped, `live actor ${label} is covered or off the map`);
        if (!tapped) continue;
        const card = page.locator('.spot-popover');
        report((await card.count()) === 1, `live actor ${label} opened no card`);
        const dismiss = card.locator('button', { hasText: 'Dismiss' });
        if (await dismiss.count()) await dismiss.click();
    }

    // Map options: switching NPCs / Enemies off hides the live actors; back on shows them again
    if (game === '2ship2harkinian') await checkActorToggles(page, report);

    // A route marked from a pin's card is drawn from the player
    const pins = page.locator('.map-landmark');
    for (let i = 0; i < (await pins.count()); i++) {
        if (!(await tapPin(pins.nth(i)))) continue;
        const mark = page.locator('.spot-popover button', { hasText: 'Mark route' });
        if (await mark.count()) {
            await mark.click();
            await page.waitForTimeout(400);
            report((await routePath(page).catch(() => '')).length > 0, 'marked route not drawn');
            const clear = page.locator('button[aria-label="Clear route"]');
            if (await clear.count()) await clear.first().click();
            return;
        }
        const dismiss = page.locator('.spot-popover button', { hasText: 'Dismiss' });
        if (await dismiss.count()) await dismiss.click();
    }
    report(false, 'no pin a player could tap offered "Mark route"');
}

/* A map with several floors switches floor from its tabs, or its dropdown where they don't fit
 * (MAP-16; the demo maps may have only one floor). */
async function checkFloorTabs(page, report) {
    const select = page.locator('.map-floors select.fl-select');
    if (await select.count()) return checkFloorDropdown(select, page, report);
    const tabs = page.locator('.seg-floors button.fl-btn');
    if ((await tabs.count()) < 2) return;
    const other = page.locator('.seg-floors button.fl-btn:not(.active)').first();
    const name = await other.innerText();
    await other.click();
    await page.waitForTimeout(200);
    const active = await page.locator('.seg-floors button.fl-btn.active').innerText();
    report(active === name, `floor tab "${name}" did not become active (active: "${active}")`);
    /* tapping the chosen floor again hands floor choice back to the player's position */
    await page.locator('.seg-floors button.fl-btn.active').click();
    await page.waitForTimeout(200);
    const back = await page.locator('.seg-floors button.fl-btn.active').innerText();
    report(back !== name, `tapping "${name}" again did not return to the player's floor`);
}

/* choosing another floor shows it; choosing the player's own again follows them (MAP-16) */
async function checkFloorDropdown(select, page, report) {
    const own = await select.inputValue();
    const other = await select.evaluate(
        (el, cur) => [...el.options].map(o => o.value).find(v => v !== cur),
        own,
    );
    await select.selectOption(other);
    await page.waitForTimeout(200);
    report((await select.inputValue()) === other, `floor "${other}" chosen but not shown`);
    await select.selectOption(own);
    await page.waitForTimeout(200);
    report((await select.inputValue()) === own, `the player's floor "${own}" chosen but not shown`);
}

export async function checkMapGestures(page, game, expect) {
    await openPanel(page, 'Map');
    const stage = page.locator('.map-stage');
    if (!(await stage.count())) return;
    const box = await stage.boundingBox();
    const centre = { cx: box.x + box.width / 2, cy: box.y + box.height / 2 };
    const report = (ok, msg) => expect(game, ok, msg);
    /* the base map draws: a vector floorplan with shapes, or a map image that loaded */
    /* (polled: a map image may still be loading when the tab opens) */
    const drawn = await page
        .waitForFunction(
            () => {
                const vp = document.querySelector('.map-viewport');
                const shapes = vp?.querySelectorAll('.map-vector-svg > *').length ?? 0;
                const img = vp?.querySelector('img.map-img');
                return shapes > 0 || Boolean(img && img.complete && img.naturalWidth > 0);
            },
            null,
            { timeout: 5000 },
        )
        .then(() => true)
        .catch(() => false);
    report(drawn, 'no base map drawn in the viewport');
    await checkZoomAndPan(page, centre, report);
    await checkPinch(page, centre, report);
    await checkNoteGestures(page, report);
    await checkFloorTabs(page, report);
}

/* A right click on the map starts a note there; Escape closes it, and so does a tap outside it. */
export async function checkMapNotes(page, game, expect) {
    const editor = page.locator('.note-quick-tags');
    const viewport = page.locator('.map-viewport');
    const box = await viewport.boundingBox();
    if (!box) return expect(game, false, 'no map viewport');
    /* a spot on bare map: nothing tappable (pin, button, card, bar) on top there */
    const at = await page.evaluate(b => {
        for (let fy = 0.3; fy <= 0.7; fy += 0.05) {
            for (let fx = 0.2; fx <= 0.8; fx += 0.05) {
                const x = b.x + b.width * fx;
                const y = b.y + b.height * fy;
                const top = document.elementFromPoint(x, y);
                const blocked = top?.closest(
                    'button, .map-landmark, .spot-popover, .panel-config-pop, .map-bar-bottom',
                );
                if (top && !blocked) return { x, y, what: top.className.baseVal ?? top.className };
            }
        }
        return null;
    }, box);
    if (!at) return expect(game, false, 'no bare spot on the map to right-click');
    const openNote = async () => {
        await page.mouse.click(at.x, at.y, { button: 'right' });
        return editor
            .waitFor({ timeout: 2000 })
            .then(() => true)
            .catch(() => false);
    };
    expect(game, await openNote(), 'a right click on the map opened no note editor');
    await page.keyboard.press('Escape');
    expect(game, (await editor.count()) === 0, 'Escape left the note editor open');
    expect(game, await openNote(), 'a second right click opened no note editor');
    await page.mouse.click(box.x + 8, box.y + box.height - 8);
    expect(game, (await editor.count()) === 0, 'a tap outside left the note editor open');
}

/* Pins on the map, counting those grouped into bubbles at overview zoom (#12). */
export async function shownPinCount(page) {
    const single = await page.locator('.map-landmark').count();
    const grouped = await page.$$eval('.map-cluster', els =>
        els.reduce((n, el) => n + Number(el.getAttribute('data-count') ?? 0), 0),
    );
    return single + grouped;
}

/* At overview zoom nearby pins group into a count bubble; tapping one zooms in and opens it up. */
export async function checkPinGroups(page, game, expect) {
    const bubbles = page.locator('.map-cluster');
    const before = await bubbles.count();
    if (before === 0) return; // nothing close enough together on this demo map
    const total = await shownPinCount(page);
    await bubbles.first().click();
    await page.waitForTimeout(300);
    expect(
        game,
        (await page.locator('.map-stage.is-detail-zoom').count()) === 1,
        'tapping a pin group did not zoom in',
    );
    expect(game, (await bubbles.count()) === 0, 'pin groups stayed after zooming in');
    expect(game, (await shownPinCount(page)) === total, 'zooming in lost or added pins');
    await page
        .locator('button[aria-label*="reset" i]')
        .first()
        .click()
        .catch(() => undefined);
}
