/* Offline check of the unsupported-version screen (docs/specs/shell.md, SHELL-32 to SHELL-41) in
 * the real app at a phone's width: the PC's word that a known game runs in a version no plugin
 * checked is put on the demo's live socket (the demo's game is always supported), with the game's
 * state held back, and the page body must say it in plain words in place of the empty Map, with
 * the versions, what to do, a link that carries nothing, the build id for a report, and nothing
 * running off the side. The unit tests hold the words and the wiring (UnsupportedVersionScreen
 * .test.tsx, App.test.tsx); this holds the layout and that nothing is sent. The phone's screenshot
 * is `<outDir>/demo-unsupported-version-*.png`. */

import path from 'node:path';

const MIN_TOUCH_PX = 44;
/* WCAG AA for body text */
const MIN_CONTRAST = 4.5;
const SUPPORT = 'https://github.com/Ryandev/gameslate-shipofharkinian/issues';
const BUILD = '0cd3fd52dd8834afa2fee593e555cb3ea893fab2';
const TITLE = 'The Legend of Zelda: Ocarina of Time (Ship of Harkinian)';
const SENTENCE = `We found ${TITLE}, but this version isn't supported yet.`;
const NOTICE = { game: TITLE, works: ['9.1.2', '9.0.0'], supportUrl: SUPPORT, buildId: BUILD };
const LINE = `soh.elf (buildId ${BUILD} not in verified offset table)`;

/** What the screen says, read in the page. */
const readWords = () => {
    const main = document.querySelector('main.unsupported-version');
    if (!main) return { said: false };
    const link = main.querySelector('a');
    const text = sel => main.querySelector(sel)?.textContent ?? '';
    return {
        said: true,
        sentence: text('h2'),
        text: main.textContent,
        code: text('code'),
        href: link?.getAttribute('href') ?? '',
        target: link?.getAttribute('target') ?? '',
        rel: link?.getAttribute('rel') ?? '',
        hasButton: [...main.querySelectorAll('button')].some(
            b => b.textContent === 'Open Settings',
        ),
    };
};

/** Where it sits and how big its parts are, read in the page. */
const readLayout = () => {
    const main = document.querySelector('main.unsupported-version');
    const box = el => {
        const r = el?.getBoundingClientRect();
        return { w: r?.width ?? 0, h: r?.height ?? 0, right: r?.right ?? 0 };
    };
    const code = main.querySelector('code');
    const style = window.getComputedStyle(code);
    return {
        top: main.getBoundingClientRect().top,
        barBottom: document
            .querySelector('.fm-panel-tabs')
            .closest('header')
            .getBoundingClientRect().bottom,
        bodies: document.querySelectorAll('main').length,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        mainOverflow: main.scrollWidth - main.clientWidth,
        button: box(main.querySelector('button')),
        link: box(main.querySelector('a')),
        code: box(code),
        /* Safari answers with the prefixed name only */
        select: style.userSelect || style.webkitUserSelect,
    };
};

/** The ratio of an element's text colour to what it sits on, read in the page. */
const readContrast = selector => {
    const el = document.querySelector(selector);
    if (!el) return 0;
    const parse = c => {
        const m = c.match(/[\d.]+/g)?.map(Number) ?? [];
        const scale = c.startsWith('color(') ? 255 : 1;
        return [m[0] * scale, m[1] * scale, m[2] * scale, m[3] ?? 1];
    };
    const layers = [];
    for (let n = el; n; n = n.parentElement)
        layers.unshift(window.getComputedStyle(n).backgroundColor);
    let bg = [0, 0, 0];
    for (const layer of layers) {
        const [r, g, b, a] = parse(layer);
        bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
    }
    const lin = v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const [hi, lo] = [lum(parse(window.getComputedStyle(el).color)), lum(bg)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

/* the PC says one game runs that no plugin reads: its hello is rewritten, its state held back */
async function holdBackTheGame(page) {
    await page.routeWebSocket('**/ws', ws => {
        const server = ws.connectToServer();
        server.onMessage(m => {
            if (typeof m !== 'string') return ws.send(m);
            const msg = JSON.parse(m);
            if (msg.type === 'hello')
                return ws.send(
                    JSON.stringify({
                        ...msg,
                        activeGameId: null,
                        lastSession: null,
                        unsupportedBuild: LINE,
                        unsupportedVersion: NOTICE,
                    }),
                );
            if (!/^(state:|event)/.test(msg.type)) ws.send(m);
        });
        ws.onMessage(m => server.send(m));
    });
}

function checkWords(w, { game, at, expect }) {
    expect(
        game,
        w.sentence === SENTENCE,
        `${at} the sentence is ${JSON.stringify(w.sentence)}`,
    ); /* SHELL-32 */
    expect(
        game,
        w.text.includes('Works with: 9.1.2, 9.0.0'),
        `${at} the working versions aren't listed`,
    ); /* SHELL-34 */
    expect(
        game,
        w.text.includes('Check Settings → Plugins') && w.href === SUPPORT && w.hasButton,
        `${at} what to do next, the button or the support link is missing (${w.href})`,
    ); /* SHELL-35 */
    expect(
        game,
        w.code === BUILD &&
            !w.sentence.includes('0cd3fd52') &&
            w.text.includes('For a problem report'),
        `${at} the build id isn't kept out of the sentence and shown for a report`,
    ); /* SHELL-36 */
    expect(
        game,
        !/[?#]/.test(w.href) && w.target === '_blank' && w.rel === 'noreferrer noopener',
        `${at} the link isn't the bare address in a new tab with no referrer`,
    ); /* SHELL-38 */
}

function checkLayout(l, c, { game, at, expect }) {
    expect(
        game,
        l.bodies === 1 && l.top >= l.barBottom - 1,
        `${at} it isn't the one body under the bar in place of the Map (top ${l.top}, bar ${l.barBottom}, ${l.bodies} bodies)`,
    ); /* SHELL-33 */
    expect(
        game,
        l.overflow <= 0 && l.mainOverflow <= 0,
        `${at} something runs off the side (${l.overflow}, ${l.mainOverflow})`,
    ); /* SHELL-41 */
    for (const [what, b] of [
        ['Open Settings', l.button],
        ['the support link', l.link],
        ["the build id's row", l.code],
    ])
        expect(
            game,
            b.w >= MIN_TOUCH_PX && b.h >= MIN_TOUCH_PX && b.right <= 360.5,
            `${at} ${what} is ${b.w}×${b.h} px, under ${MIN_TOUCH_PX} or off the screen`,
        ); /* SHELL-41 */
    expect(
        game,
        l.select === 'all',
        `${at} the build id isn't selectable in one tap`,
    ); /* SHELL-36 */
    expect(
        game,
        c.sentence >= MIN_CONTRAST && c.body >= MIN_CONTRAST,
        `${at} its text reads at ${c.sentence.toFixed(2)}:1 and ${c.body.toFixed(2)}:1`,
    ); /* SHELL-41 */
}

/** SHELL-32 to 41, in Chrome and WebKit at a phone's width. */
export async function checkUnsupportedVersion({ browser, engine, game, url, expect, outDir }) {
    const ask = { game, at: `${engine}, the unsupported-version screen:`, expect };
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
    try {
        const page = await ctx.newPage();
        const outside = [];
        page.on('request', r => {
            const host = new URL(r.url()).hostname;
            if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) outside.push(r.url());
        });
        await holdBackTheGame(page);
        await page.goto(url);
        await page.waitForSelector('main.unsupported-version', { timeout: 8000 }).catch(() => {});
        const words = await page.evaluate(readWords);
        expect(game, words.said, `${ask.at} the body never said it`); /* SHELL-33 */
        if (!words.said) return;
        checkWords(words, ask);
        await page.waitForTimeout(500);
        expect(
            game,
            outside.length === 0,
            `${ask.at} showing it requested ${outside.join(', ')}`,
        ); /* SHELL-38 */
        const contrast = {
            sentence: await page.evaluate(readContrast, 'main.unsupported-version h2'),
            body: await page.evaluate(readContrast, 'main.unsupported-version p'),
        };
        checkLayout(await page.evaluate(readLayout), contrast, ask);
        const shot = `demo-unsupported-version-${engine}-phone.png`;
        await page.screenshot({ path: path.join(outDir, shot) });
        /* with Settings in front the body is Settings', and the sentence is the line under the bar */
        await page.locator('[data-panel-tab="settings"]').first().click();
        await page.waitForSelector('.settings-page', { timeout: 5000 }).catch(() => {});
        const line = await page.locator('.unsupported-game').first().textContent();
        expect(
            game,
            line === SENTENCE,
            `${ask.at} over Settings the line under the bar says ${JSON.stringify(line)}`,
        ); /* SHELL-33 */
    } finally {
        await ctx.close();
    }
}
