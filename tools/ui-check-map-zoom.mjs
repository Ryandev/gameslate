/**
 * ui:demo's map zoom helpers and the zoom checks without buttons (MAP-43): + and − on the focused
 * map, the double-click, and waiting out the zoom's easing. Split from ui-check-gestures.mjs.
 */

export const viewportWidth = page =>
    page.$eval(
        '.map-viewport',
        el => parseFloat(el.style.width) || el.getBoundingClientRect().width,
    );
/**
 * Presses + or − on the focused map `times` times (MAP-43: the keyboard's zoom, now the tools have
 * no zoom buttons). The keys go to the map itself, as Tab would leave them.
 */
export async function zoomByKeys(page, key, times) {
    await page.focus('.map-stage');
    for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

/* A point on the map with no pin, button or card under it (pins open their own card instead). */
export function findEmptySpot(page) {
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

/* the zoom eases in: wait for it, with room for a loaded runner */
export async function zoomedPast(page, width, timeoutMs = 3000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        if ((await viewportWidth(page)) > width) return true;
        await page.waitForTimeout(100);
    }
    return false;
}

/* the drawn map's width once it stops changing (the zoom eases), polled with room for a loaded runner */
export async function settledWidth(page, timeoutMs = 3000) {
    const widths = [];
    for (const until = Date.now() + timeoutMs; Date.now() < until;) {
        widths.push(await viewportWidth(page));
        if (widths.length >= 3 && widths.slice(-3).every(w => w === widths.at(-1))) break;
        await page.waitForTimeout(100);
    }
    return widths.at(-1);
}

/**
 * MAP-43: a mouse's double-click, the single-pointer zoom beside the double-tap: on the zoomed
 * map (the double-tap left it so) it goes back to the whole map, and again zooms in.
 */
export async function checkDoubleClick(page, fittedWidth, report) {
    /* found again on the zoomed map: the double-tap's spot can now lie under a pin */
    const onZoomed = await findEmptySpot(page);
    report(onZoomed !== null, 'MAP-43: no empty spot on the zoomed map to double-click');
    if (!onZoomed) return;
    await page.mouse.dblclick(onZoomed.x, onZoomed.y);
    const back = await settledWidth(page);
    /* MAP-43 */
    report(
        Math.abs(back - fittedWidth) < 2,
        `MAP-43: a double-click on the zoomed map did not go back to the whole map (${fittedWidth} px wide fitted, ${back} after)`,
    );
    const onFitted = await findEmptySpot(page);
    if (!onFitted) return report(false, 'MAP-43: no empty spot on the whole map to double-click');
    await page.mouse.dblclick(onFitted.x, onFitted.y);
    /* MAP-43 */
    report(
        await zoomedPast(page, fittedWidth * 1.3),
        `MAP-43: a double-click did not zoom in (${fittedWidth} px wide before, ${await viewportWidth(page)} after)`,
    );
}
