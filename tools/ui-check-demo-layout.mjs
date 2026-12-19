/* The demo page's layout checks (DEMO-13, DEMO-06, DEMO-26), in a real browser at the widths the
 * page is judged at. Each assertion is one that fails when the CSS it guards is taken away; the
 * page check proves that by appending the breakage to the built CSS (testing.md). They report
 * through the check's own `expect`. */

const BOX = s => `(() => {
    const e = document.querySelector(${JSON.stringify(s)});
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
})()`;

const box = (page, selector) => page.evaluate(BOX(selector));

const near = (a, b) => Math.abs(a - b) <= 1;

/** The page scrolls (the app's own sheet stops that; the demo gives it back) and keeps its text out of the app. */
async function checkScrollAndText(page, expect, width, at) {
    /* the page scrolls: the app's own sheet stops that, and the demo gives it back */
    const scrolls = await page.evaluate(() => {
        const s = document.scrollingElement;
        return {
            tall: s.scrollHeight > window.innerHeight,
            overflow: window.getComputedStyle(document.body).overflowY,
        };
    });
    expect(scrolls.tall, `DEMO-13: the page is no taller than the window ${at}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(width / 2, 100);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(300);
    const y = await page.evaluate(() => window.scrollY);
    expect(y > 0, `DEMO-13: the wheel does not scroll the page ${at} (scrollY ${y})`);
    await page.evaluate(() => window.scrollTo(0, 0));
    /* the page's text settings stay out of the app (DEMO-06) */
    /* the app is there once its map is built */
    await page.locator('.fm-shell').waitFor({ timeout: 210_000 });
    const line = await page.evaluate(
        () =>
            window.getComputedStyle(document.querySelector('.fm-shell') ?? document.body)
                .lineHeight,
    );
    expect(line === 'normal', `DEMO-06: the page's line height leaks into the app (${line}) ${at}`);
}

/** On a wide window the app has the room its own wide layout needs; on a phone the frame takes the width. */
function checkWidth(expect, { width, device, app, at }) {
    if (width >= 1000) {
        /* the app's own wide layout needs 781px */
        expect(app.width >= 781, `DEMO-13: the app is narrower than its wide layout ${at}`);
        expect(
            Math.abs(device.x + device.width / 2 - width / 2) < 2,
            `DEMO-13: the device is not centred ${at}`,
        );
    } else {
        /* a phone: the frame takes the width the page's padding leaves */
        expect(
            device.width >= width - 2 * 16 - 1,
            `DEMO-13: the device does not take the phone's width ${at}`,
        );
    }
}

/** The column, the frame, the scroll and the app's own text settings at one window width. */
export async function checkLayout(page, expect, width) {
    /* the page draws its parts once its data is in */
    await page.locator('.demo-engine').waitFor({ timeout: 30000 });
    const [engine, device, screen, app] = await Promise.all(
        ['.demo-engine', '.demo-device', '.demo-screen', '#app'].map(s => box(page, s)),
    );
    const at = `at ${width}px (${JSON.stringify({ engine, device, screen, app })})`;
    expect(
        Boolean(engine && device && screen && app),
        `DEMO-13: a part of the layout is missing ${at}`,
    );
    if (!(engine && device && screen && app)) return;
    expect(app.y >= engine.y + engine.height - 1, `DEMO-13: the app is not below the game ${at}`);
    /* the app fills its frame, and has a height */
    expect(
        near(app.x, screen.x) &&
            near(app.y, screen.y) &&
            near(app.width, screen.width) &&
            near(app.height, screen.height) &&
            app.height > 0,
        `DEMO-13: the app does not fill its frame ${at}`,
    );
    /* the frame is a frame: the screen sits inside the device with its bezel all round */
    expect(
        screen.x - device.x >= 6 &&
            device.right - screen.right >= 6 &&
            screen.y - device.y >= 6 &&
            device.bottom - screen.bottom >= 6,
        `DEMO-13: the app is not inside a device frame ${at}`,
    );
    checkWidth(expect, { width, device, app, at });
    await checkScrollAndText(page, expect, width, at);
}

/** The hero's buttons are a touch size, and the one that says "Play the game" goes to the game. */
export async function checkHero(page, expect) {
    const buttons = await page.evaluate(() =>
        [...document.querySelectorAll('.demo-btn')].map(b => ({
            text: b.textContent,
            height: b.getBoundingClientRect().height,
            href: b.getAttribute('href'),
        })),
    );
    expect(
        buttons.length === 2 && buttons.every(b => b.height >= 44),
        `DEMO-26: the hero's buttons are under 44px tall (${JSON.stringify(buttons)})`,
    );
    expect(
        (await page.locator('#game').count()) === 1 &&
            buttons.some(b => b.text === 'Play the game' && b.href === '#game'),
        'DEMO-26: "Play the game" does not go to an element with the id game',
    );
    const foot = await page.evaluate(() =>
        [...document.querySelectorAll('footer.demo-footer a')].map(a => a.getAttribute('href')),
    );
    expect(
        foot.some(h => /releases\/latest$/.test(h ?? '')) && foot.includes('licences/GPL-2.0.txt'),
        `DEMO-24: the footer is missing its release link or its notices (${JSON.stringify(foot)})`,
    );
}

/**
 * At phone width the map's controls and its cards sit inside the app's screen, not the window:
 * the app sizes some of them from the window's width, which is wider than the frame's screen.
 */
export async function checkPhoneMap(page, expect) {
    const screen = await box(page, '.demo-screen');
    await page.locator('.map-stage').scrollIntoViewIfNeeded();
    const outside = await page.evaluate(() => {
        const s = document.querySelector('.demo-screen').getBoundingClientRect();
        return [...document.querySelectorAll('.map-bar-bottom button, .map-bar-top button')]
            .filter(b => b.getBoundingClientRect().right > s.right + 0.5)
            .map(b => b.getAttribute('aria-label') ?? b.textContent);
    });
    expect(
        outside.length === 0,
        `DEMO-13: map controls are cut off at the screen's edge at 390px (${JSON.stringify(outside)})`,
    );
    const marker = await page.evaluate(() => {
        const s = document.querySelector('.map-stage').getBoundingClientRect();
        for (const el of document.querySelectorAll('.map-stage .map-landmark.kind-poi')) {
            const r = el.getBoundingClientRect();
            const x = r.x + r.width / 2;
            const y = r.y + r.height / 2;
            const inside =
                x > s.x + 20 &&
                x < s.right - 20 &&
                y > Math.max(s.y, 0) + 80 &&
                y < Math.min(s.bottom, window.innerHeight) - 90;
            if (inside && document.elementFromPoint(x, y)?.closest('.map-landmark') === el)
                return { x, y };
        }
        return null;
    });
    expect(marker !== null, 'DEMO-13: no marker to open a card from at 390px');
    if (!marker) return;
    await page.mouse.click(marker.x, marker.y);
    await page.waitForSelector('.spot-popover', { timeout: 5000 }).catch(() => {});
    const card = await box(page, '.spot-popover');
    expect(
        card !== null && card.right <= screen.right + 0.5 && card.x >= screen.x - 0.5,
        `DEMO-13: the spot card does not fit inside the app's screen at 390px (${JSON.stringify({ card, screen })})`,
    );
}
