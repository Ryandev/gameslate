/*
 * The steps of tools/ui-check-map-closeup.mjs that drive the page beyond the zoom (a change of floor,
 * a lost request) and the verdict on what they showed (docs/specs/map.md, MAP-612, MAP-616,
 * MAP-617, MAP-620).
 */
import {
    isRetryUrl,
    judgeAsks,
    judgeLostRequest,
    judgeNothingHeld,
} from './ui-check-map-closeup-judges.mjs';

/** Another floor than `keepName`'s: the pictures drawn on this one are let go (MAP-616). */
export async function showOtherFloor(page, keepName) {
    const select = page.locator('.map-floors select.fl-select');
    if (await select.count()) {
        const other = await select
            .locator('option')
            .evaluateAll(
                (options, name) => options.find(o => !o.textContent.includes(name))?.value,
                keepName,
            );
        if (other === undefined) return false;
        await select.selectOption(other);
        return true;
    }
    const others = page.locator('.map-floors button.fl-btn', { hasNotText: keepName });
    if ((await others.count()) === 0) return false;
    await others.first().click();
    return true;
}

/** What the page still holds of the pictures it made, by id (MAP-616). */
export const heldNow = page => page.evaluate(() => window.closeUpWatch.held());

/** The first request for a room's picture is refused (MAP-617); the retry is let through. */
export async function loseFirstRequestOf(page, room, roomOf) {
    const lost = { aborted: 0, picture: '' };
    await page.route(/\/maps\/close-[\w.-]+\.\w+/, route => {
        const url = route.request().url();
        const id = /\/maps\/(close-[\w.-]+)\.\w+/.exec(url)?.[1] ?? '';
        if (lost.aborted === 0 && roomOf(id) === room && !isRetryUrl(url)) {
            lost.aborted += 1;
            lost.picture = id;
            return route.abort();
        }
        return route.continue();
    });
    return lost;
}

/** What the run saw of the asks, the drops and the lost request, judged (`from`: the layer's). */
export function judgeFlow(at, result, from, report) {
    judgeAsks(at, result.asks, from, report);
    judgeNothingHeld(at, 'the zoom out', result.heldAfterZoomOut, report);
    report(
        result.floorSwitched,
        `${at}: the floor list has no floor but the close rooms', so a change of floor was never tried (MAP-620)`,
    );
    judgeNothingHeld(at, 'a change of floor', result.heldAfterFloor, report);
    judgeLostRequest(
        at,
        { ...result.lost, drawn: result.drawnAtZoom.includes('hall_mid') },
        report,
    );
}
