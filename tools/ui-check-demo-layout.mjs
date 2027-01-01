/* The demo page check's layout and sound rows (DEMO-13, DEMO-33): where the game and the app
 * stand at each width, that the page scrolls, that the map's place card and controls fit the
 * app's frame, and that only the Sound button makes the game heard. They report through the
 * check's own `expect`. */

let expect = () => {};

export function configureLayout(deps) {
    ({ expect } = deps);
}

const box = (page, selector) => page.locator(selector).first().boundingBox();
/* several boxes at one moment: the page moves while the engine starts (its controls appear) */
const boxesNow = (page, selectors) =>
    page.evaluate(
        list =>
            list.map(s => {
                const r = document.querySelector(s)?.getBoundingClientRect();
                return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
            }),
        selectors,
    );
/* the game's place has settled (its engine started, or said why not) before anything is measured */
const settled = page =>
    page
        .locator('.demo-engine:not([data-engine=loading])')
        .waitFor({ timeout: 30000 })
        .catch(() => {});
/* within a pixel, the way a box rounds */
const near = (a, b) => Math.abs(a - b) <= 1;
const sameBox = (a, b) =>
    a &&
    b &&
    near(a.x, b.x) &&
    near(a.y, b.y) &&
    near(a.width, b.width) &&
    near(a.height, b.height);
const inside = (inner, outer) =>
    inner &&
    outer &&
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1;

/* the app fills its frame's screen at every width, with a height */
async function appFillsScreen(page, width) {
    const [app, screen] = await boxesNow(page, ['#app', '.demo-screen']);
    /* DEMO-13 */
    expect(
        sameBox(app, screen) && app.height > 0,
        `DEMO-13: at ${width}px the app does not fill its frame (${JSON.stringify({ app, screen })})`,
    );
    return app;
}

/* the frame is a bezel round the app, the page's text settings stay out of the app, and the
 * header's buttons are a touch size */
async function frameTextAndButtons(page, width) {
    const [device, screen] = await boxesNow(page, ['.demo-device', '.demo-screen']);
    /* DEMO-13 */
    expect(
        device &&
            screen &&
            screen.x - device.x >= 4 &&
            device.x + device.width - (screen.x + screen.width) >= 4 &&
            screen.y - device.y >= 4 &&
            device.y + device.height - (screen.y + screen.height) >= 4,
        `DEMO-13: at ${width}px the app is not inside a device frame (${JSON.stringify({ device, screen })})`,
    );
    await page
        .locator('#app .fm-shell')
        .waitFor({ timeout: 210_000 })
        .catch(() => {});
    const line = await page.evaluate(() => {
        const shell = document.querySelector('#app .fm-shell');
        return shell ? window.getComputedStyle(shell).lineHeight : null;
    });
    /* DEMO-06 */
    expect(
        line === 'normal',
        `DEMO-06: at ${width}px the page's line height reaches the app (${line})`,
    );
    const small = await page.evaluate(() =>
        [...document.querySelectorAll('#demo-top .demo-btn, #demo-top a')]
            .filter(b => b.getClientRects().length > 0 && b.getBoundingClientRect().height < 44)
            .map(b => b.textContent),
    );
    /* DEMO-26 */
    expect(
        small.length === 0,
        `DEMO-26: at ${width}px the header's ${JSON.stringify(small)} is under 44px tall`,
    );
}

/* DEMO-13: on a wide screen the app's frame stands beside the game, level with it and close */
export async function checkSideBySide(page) {
    await settled(page);
    await frameTextAndButtons(page, 1440);
    const app = await appFillsScreen(page, 1440);
    const [stage, device] = await boxesNow(page, ['.demo-stage', '.demo-device']);
    const gap = device.x - (stage.x + stage.width);
    /* DEMO-13 */
    expect(
        gap >= 8 && gap <= 48 && Math.abs(device.y - stage.y) <= 24,
        `DEMO-13: at 1440px the app is not beside the game, level and close (gap ${gap}, tops ${stage.y}/${device.y})`,
    );
    /* DEMO-13: the app's narrow rules start at 600px; its frame is never narrower beside the game */
    expect(app.width >= 560, `DEMO-13: at 1440px the app is ${app.width}px wide`);
    /* DEMO-13: the game is the larger picture */
    expect(stage.width > app.width, `DEMO-13: at 1440px the game is narrower than the app`);
}

/* DEMO-13: between, the app is right under the game, as wide as a tablet */
export async function checkStackedTablet(page) {
    await settled(page);
    const app = await appFillsScreen(page, 1100);
    const [engine, device] = await boxesNow(page, ['.demo-engine', '.demo-device']);
    const gap = device.y - (engine.y + engine.height);
    /* DEMO-13 */
    expect(
        gap >= 0 && gap <= 110,
        `DEMO-13: at 1100px the app is not right under the game (gap ${gap})`,
    );
    /* DEMO-13: the app's own wide layout (781px and up) fits */
    expect(app.width >= 781, `DEMO-13: at 1100px the app is ${app.width}px wide`);
}

/* DEMO-13: on a phone, stacked tightly, the game first, the app's top in the first screen, and the
 * page scrolls (the app's own sheet stops it; the demo's lets it) */
export async function checkPhone(page) {
    await settled(page);
    await frameTextAndButtons(page, 390);
    await appFillsScreen(page, 390);
    const [engine, device] = await boxesNow(page, ['.demo-engine', '.demo-device']);
    const gap = device.y - (engine.y + engine.height);
    /* DEMO-13 */
    expect(
        gap >= 0 && gap <= 110,
        `DEMO-13: at 390px the app is not right under the game (gap ${gap})`,
    );
    /* DEMO-13 */
    expect(device.y < 844, `DEMO-13: at 390px the app starts below the first screen (${device.y})`);
    /* DEMO-13: the frame is the window's width but for the page's edge */
    expect(
        device.width >= 390 - 2 * 12 - 1,
        `DEMO-13: at 390px the app's frame is ${device.width}px wide`,
    );
    /* DEMO-13: nothing runs off the side: the frame's right edge is inside the window (it was 426px
     * wide on a 390px phone, #707) */
    const side = await page.evaluate(() => ({
        wide: (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth,
        deviceRight: document.querySelector('.demo-device')?.getBoundingClientRect().right ?? 0,
        window: window.innerWidth,
    }));
    expect(
        side.wide <= 0 && side.deviceRight <= side.window,
        `DEMO-13: at 390px the page runs off the side (${JSON.stringify(side)})`,
    );
    const scroll = await page.evaluate(() => ({
        height: document.scrollingElement?.scrollHeight ?? 0,
        window: window.innerHeight,
    }));
    /* DEMO-13 */
    expect(
        scroll.height > scroll.window,
        `DEMO-13: at 390px the page is not taller than the window`,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(195, 120);
    await page.mouse.wheel(0, 400);
    await page
        .waitForFunction(() => window.scrollY > 0, undefined, { timeout: 5000 })
        .catch(() => {});
    /* DEMO-13: a real wheel scrolls it */
    expect(
        (await page.evaluate(() => window.scrollY)) > 0,
        'DEMO-13: at 390px the mouse wheel does not scroll the page',
    );
    await page.evaluate(() => window.scrollTo(0, 0));
}

/* DEMO-13: at 390px a marker's place card and the map's own buttons fit inside the app's frame */
export async function checkPhoneMap(page) {
    await page.locator('.demo-device').scrollIntoViewIfNeeded();
    const screen = await box(page, '.demo-screen');
    const tools = await page.evaluate(() =>
        [...document.querySelectorAll('.map-bar-bottom button, .map-bar-top button')]
            .filter(b => b.getClientRects().length > 0)
            .map(b => {
                const r = b.getBoundingClientRect();
                return {
                    name: b.getAttribute('aria-label') ?? b.textContent,
                    box: { x: r.x, y: r.y, width: r.width, height: r.height },
                };
            }),
    );
    const cut = tools.filter(t => !inside(t.box, screen)).map(t => t.name);
    /* DEMO-13: every map button, Follow among them (MAP-43: no zoom buttons) */
    expect(
        tools.some(t => t.name?.trim() === 'Follow') && cut.length === 0,
        `DEMO-13: at 390px the map's buttons ${JSON.stringify(cut)} are cut off (of ${tools.length})`,
    );
    const marker = page.locator('.map-stage .map-landmark').first();
    /* DEMO-13 */
    expect((await marker.count()) > 0, 'DEMO-13: at 390px the map has no marker to open');
    if ((await marker.count()) === 0) return;
    await marker.click({ force: true });
    const card = await page
        .locator('#app .spot-popover')
        .first()
        .waitFor({ timeout: 5000 })
        .then(() => box(page, '#app .spot-popover'))
        .catch(() => null);
    /* DEMO-13 */
    expect(card !== null, 'DEMO-13: at 390px a tap on a marker opened no place card');
    /* DEMO-13 */
    expect(
        card === null || inside(card, screen),
        `DEMO-13: at 390px the place card is cut off by the app's frame (${JSON.stringify({ card, screen })})`,
    );
}

/* the gates the engine's frame plays its sound through (tools/demo-engine/shell.js) */
/* the button's message reaches the frame a task later: wait until every gate reads `value` */
const gainsBecome = (page, value) =>
    page
        .frameLocator('iframe.demo-engine-frame')
        .locator('body')
        .evaluate(
            (_, v) =>
                new Promise(resolve => {
                    const until = window.performance.now() + 5000;
                    const look = () =>
                        window.soundGains.every(g => g.gain.value === v) ||
                        window.performance.now() > until
                            ? resolve(undefined)
                            : setTimeout(look, 50);
                    look();
                }),
            value,
        )
        .catch(() => {});
const gains = page =>
    page
        .frameLocator('iframe.demo-engine-frame')
        .locator('body')
        .evaluate(() => window.soundGains.map(g => g.gain.value));

/* DEMO-33: the game is silent until the Sound button is pressed, a click on the game does not
 * change that, and the button turns it off again */
export async function checkSound(page) {
    const sound = page.getByTestId('sound');
    const box = await sound.boundingBox();
    /* DEMO-33: a full tap height */
    expect((box?.height ?? 0) >= 44, `DEMO-33: the Sound button is ${box?.height}px tall`);
    /* a click and a key on the game first: the engine makes its sound by then, and its library
     * resumes audio on that gesture */
    await page.locator('iframe.demo-engine-frame').click({ position: { x: 60, y: 40 } });
    await page.keyboard.press('Enter');
    await page
        .frameLocator('iframe.demo-engine-frame')
        .locator('body')
        .evaluate(
            () =>
                new Promise((resolve, reject) => {
                    const until = Date.now() + 20000;
                    const look = () =>
                        window.soundGains.length > 0
                            ? resolve()
                            : Date.now() > until
                              ? reject(new Error('no sound'))
                              : setTimeout(look, 200);
                    look();
                }),
        )
        .catch(() => {});
    const clicked = await gains(page);
    /* DEMO-33: the engine made its sound and it goes through the gate */
    expect(clicked.length > 0, 'DEMO-33: the engine made no sound to gate');
    /* DEMO-33: off to start with, and a click on the game never unmutes */
    expect(
        (await sound.getAttribute('aria-pressed')) === 'false' && clicked.every(v => v === 0),
        `DEMO-33: a click on the game turned sound on, or it was on to start with (${clicked})`,
    );
    await sound.click();
    await gainsBecome(page, 1);
    const on = await gains(page);
    /* DEMO-33 */
    expect(
        (await sound.getAttribute('aria-pressed')) === 'true' &&
            on.length > 0 &&
            on.every(v => v === 1),
        `DEMO-33: the Sound button did not turn the sound on (${on})`,
    );
    await sound.click();
    await gainsBecome(page, 0);
    const off = await gains(page);
    /* DEMO-33 */
    expect(
        (await sound.getAttribute('aria-pressed')) === 'false' && off.every(v => v === 0),
        `DEMO-33: the Sound button did not turn the sound off again (${off})`,
    );
}

/* a row of Settings as its sheet draws it: a line with no bullet, its parts beside each other, and
 * tall enough for a finger */
const settingsRowsBare = page =>
    page.evaluate(() =>
        [...document.querySelectorAll('.settings-list .settings-row')]
            .filter(row => row.getClientRects().length > 0)
            .filter(row => {
                const list = row.closest('.settings-list');
                return (
                    window.getComputedStyle(row).display !== 'flex' ||
                    window.getComputedStyle(list).listStyleType !== 'none' ||
                    row.getBoundingClientRect().height < 44
                );
            })
            .map(row => row.textContent),
    );

/* DEMO-80: Settings, and Chat AI inside it, are drawn with their own sheets */
export async function checkSettings(page, width) {
    await page.locator('#app .fm-topbar-cog').click();
    const rows = page.locator('.settings-list .settings-row');
    await rows
        .first()
        .waitFor({ timeout: 10000 })
        .catch(() => {});
    /* DEMO-80 */
    expect((await rows.count()) > 3, `DEMO-80: at ${width}px Settings has no rows to look at`);
    const bare = await settingsRowsBare(page);
    /* DEMO-80 */
    expect(
        bare.length === 0,
        `DEMO-80: at ${width}px Settings draws rows without its sheet: ${bare.join(', ')}`,
    );
    await page.locator('.settings-row[data-page="ai"]').click();
    const title = page.locator('.settings-card .settings-page-title');
    await title.waitFor({ timeout: 10000 }).catch(() => {});
    /* DEMO-80 */
    expect((await title.count()) === 1, `DEMO-80: at ${width}px Chat AI's page did not open`);
}
