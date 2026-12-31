/*
 * Settings → Share, Add a device and Help in the browser (STEAMENTRY-15, 27, SETTINGS-834, 845 to
 * 847, PAIRING-141), in Chromium and WebKit, on a phone, an iPad and a Steam Deck's 1280 x 800. At each
 * the page is worked three ways: by touch, by the keyboard, and by a controller (a made-up one the
 * page reads as it reads a real one). The PC's answers are the check's own, so the devices, the code
 * and the address are the same on every machine; ui-check-network.mjs asks the real ones. The judges
 * are ui-check-add-device-judge.mjs. A run that never reached its subject fails, and says so.
 */

import { closeRouted } from './close-routed.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import {
    addPageProblems,
    focusProblems,
    helpLinkProblems,
    qrProblems,
    renameProblems,
} from './ui-check-add-device-judge.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

const STEP_MS = 10_000;
const SETTLED_MS = 700;
/* longer than the 300 ms the page ignores a press after it places the focus (STEAMENTRY-28) */
const QUIET_MS = 450;
const ALL_PARTS = ['the QR code', 'the digits', 'Done'];
const SIZES = [
    { name: 'phone', width: 390, height: 780, whole: ['the QR code'] },
    { name: 'iPad', width: 820, height: 1180, whole: ALL_PARTS },
    { name: '1280x800', width: 1280, height: 800, whole: ALL_PARTS },
];
/* only the code is looked at here: a phone on its side, and a TV for the size of the digits */
const LOOKS = [
    { name: '932x430', width: 932, height: 430 },
    { name: '844x390', width: 844, height: 390 },
    { name: '667x375', width: 667, height: 375 },
];
const TV = { name: '1920x1080', width: 1920, height: 1080 };
const SWITCH = 'Let other devices on this network connect';
const HELP = 'Is it safe on public Wi-Fi?';
const ADD = 'Add a device';
const NAMED = 'Joshua’s iPhone';

const NETWORK = {
    lan: true,
    fixed: false,
    link: 'http://gaming-pc.local:4310/',
    addressLink: 'http://192.168.1.250:4310/',
    secureLink: 'https://gaming-pc.local:4310/',
    authority: null,
    checkProblem: null,
    pcOs: 'other',
    here: true,
    problem: null,
};
const CODE = {
    id: 'c1',
    link: 'https://gaming-pc.local:4310/#pair=AAAAAAAAAAAAAAAAAAAAAA',
    shortCode: '4071 8263',
    landingLink: 'http://gaming-pc.local:4310/',
    expiresInS: 900,
};

/** The PC as this check has it: two devices, a code when one is asked for, and names it keeps.
 * `turnedOff` counts what was sent to the switch. */
export async function answerAsPc(page) {
    const pc = { turnedOff: 0, renames: [] };
    const view = {
        asker: 'pc',
        main: 'device',
        devices: [
            { id: 'a', name: 'iPad · Safari', lastSeen: Date.now(), connected: true, main: true },
            { id: 'b', name: 'iPhone · Safari', lastSeen: 0, connected: false, main: false },
        ],
        pending: [],
    };
    const json = (route, body) =>
        route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    await page.route('**/api/network', route => {
        if (route.request().method() === 'POST') pc.turnedOff += 1;
        return json(route, NETWORK);
    });
    await page.route('**/api/pairing', route => json(route, view));
    await page.route('**/api/pairing/add', route => {
        view.pending = [{ id: CODE.id, expiresInS: CODE.expiresInS }];
        return json(route, CODE);
    });
    await page.route('**/api/pairing/rename', route => {
        const { id, name } = JSON.parse(route.request().postData() ?? '{}');
        pc.renames.push(name);
        view.devices = view.devices.map(d => (d.id === id ? { ...d, givenName: name } : d));
        return json(route, view);
    });
    return pc;
}

/* A controller the page can read: `__pad.press(button)` holds a button of the standard mapping
 * for a few frames, then lets it go. Runs before the page's own scripts.
 * It presses only once the page takes a press, by the page's own clock: a controller is ignored for
 * 500 ms after the window gains the focus (STEAMENTRY-04) and a press for 300 ms after the focus was
 * placed (STEAMENTRY-28), and on a busy computer the window's focus comes well after the page (#1218). */
function plugInPad() {
    const WINDOW_QUIET_MS = 650;
    const FOCUS_QUIET_MS = 400;
    let quietUntil = 0;
    const quietFor = ms => () => {
        quietUntil = Math.max(quietUntil, window.performance.now() + ms);
    };
    window.addEventListener('focus', quietFor(WINDOW_QUIET_MS));
    window.addEventListener('pageshow', quietFor(WINDOW_QUIET_MS));
    document.addEventListener('focusin', quietFor(FOCUS_QUIET_MS), true);
    const buttons = Array.from({ length: 17 }, () => ({
        pressed: false,
        touched: false,
        value: 0,
    }));
    const pad = { index: 0, id: 'check', connected: true, mapping: 'standard', axes: [0, 0, 0, 0] };
    navigator.getGamepads = () => [{ ...pad, buttons }, null, null, null];
    const frames = async n => {
        for (let i = 0; i < n; i++) await new Promise(done => requestAnimationFrame(done));
    };
    window.__pad = {
        press: async button => {
            while (!document.hasFocus() || window.performance.now() < quietUntil) await frames(1);
            buttons[button].pressed = true;
            await frames(3);
            buttons[button].pressed = false;
            await frames(3);
        },
    };
}

const PAD = { press: 0, back: 1, up: 12, down: 13, left: 14, right: 15 };
const KEY = {
    press: 'Enter',
    back: 'Escape',
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
};
const HANDS = {
    keyboard: (page, what) => page.keyboard.press(KEY[what]),
    controller: (page, what) => page.evaluate(b => window.__pad.press(b), PAD[what]),
};

/** Run in the page: the control in focus, by its name, and its ring. */
function focused() {
    const el = document.activeElement;
    const s = window.getComputedStyle(el);
    return {
        name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim() || el.tagName,
        ring: {
            style: s.outlineStyle,
            width: s.outlineStyle === 'none' ? 0 : Number.parseFloat(s.outlineWidth),
        },
    };
}

/** Run in the page: Add a device as it opened. */
function measureAdd() {
    const page = document.querySelector('.settings-page').getBoundingClientRect();
    const part = (name, el) => {
        if (!el) return [];
        const r = el.getBoundingClientRect();
        const top = Math.max(r.top, page.top, 0);
        const bottom = Math.min(r.bottom, page.bottom, window.innerHeight);
        return [{ name, bottom: r.bottom, shown: Math.max(0, bottom - top) / r.height }];
    };
    const qr = document.querySelector('.add-view .share-qr');
    const done = [...document.querySelectorAll('.add-view button')].find(
        b => b.textContent.trim() === 'Done',
    );
    const box = qr?.getBoundingClientRect();
    const scroller = document.querySelector('.settings-page');
    /* what is in it, as drawn, is wider than the room inside its padding */
    const outgrown = el => {
        const inside = document.createRange();
        inside.selectNodeContents(el);
        const s = window.getComputedStyle(el);
        const room =
            el.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
        return inside.getBoundingClientRect().width > room + 1;
    };
    return {
        viewHeight: window.innerHeight,
        qr: box ? { width: box.width, height: box.height } : null,
        parts: [
            ...part('the QR code', qr),
            ...part('the digits', document.querySelector('.add-view .code-boxes')),
            ...part('Done', done),
        ],
        boxes: document.querySelectorAll('.add-view .code-box').length,
        digitPx: Number.parseFloat(
            window.getComputedStyle(document.querySelector('.add-view .code-box') ?? document.body)
                .fontSize,
        ),
        wide: scroller.scrollWidth - scroller.clientWidth,
        spills: [...document.querySelectorAll('.add-view .code-box, .add-view .add-step')]
            .filter(outgrown)
            .map(el => el.className),
    };
}

/** Run in the page: the i's box, and what a press at each of its corners meets. */
function measureHelpLink() {
    const i = document.querySelector('.share-i');
    if (!i) return null;
    const r = i.getBoundingClientRect();
    const at = (x, y) => {
        const el = document.elementFromPoint(x, y);
        if (el === i || i.contains(el)) return 'the i';
        return el?.closest('[role="switch"]') ? 'the switch' : (el?.className ?? 'nothing');
    };
    /* just inside the box, on the axes of its round shape */
    const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
    return {
        width: r.width,
        height: r.height,
        corners: [at(cx, r.top + 1), at(cx, r.bottom - 1), at(r.left + 1, cy), at(r.right - 1, cy)],
    };
}

/** Run in the page: the open rename field and its two buttons. */
function measureRename() {
    const form = document.querySelector('.device-rename');
    const field = form?.querySelector('input');
    if (!field) return null;
    return {
        textPx: Number.parseFloat(window.getComputedStyle(field).fontSize),
        controls: [...form.querySelectorAll('input, button')].map(el => ({
            name: el.textContent.trim() || 'the field',
            height: el.getBoundingClientRect().height,
        })),
    };
}

async function reach(what, step) {
    try {
        return await step();
    } catch (err) {
        throw new Error(
            `the add-device check never met its subject: ${what} was not reached (${err.message.split('\n')[0]})`,
            { cause: err },
        );
    }
}

const titleOf = page => page.locator('.settings-page-title').innerText();
const rowOf = (page, n) => page.locator('[aria-labelledby="your-devices"] .device-row').nth(n);
const see = (page, selector) => page.waitForSelector(selector);

/** Opens the app at Share, in a browser of its own; `body` gets the page and the PC's record. */
async function onShare(browser, { port, game }, size, body) {
    const ctx = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 1,
        hasTouch: true,
    });
    try {
        ctx.setDefaultTimeout(STEP_MS);
        await seedSpoilers(ctx, spoilerPrefs([game], 'all'));
        await ctx.addInitScript(plugInPad);
        const page = await ctx.newPage();
        const pc = await answerAsPc(page);
        await page.goto(`http://localhost:${port}/`);
        await reach('the app', () => see(page, '[data-panel-tab="settings"]'));
        await reach('Share', async () => {
            await openSettingsPage(page, 'share');
            await see(page, '.share-i');
        });
        /* a controller's presses are ignored for half a second after the page loads (SETTLE_MS) */
        await page.waitForTimeout(SETTLED_MS);
        return await body(page, pc);
    } finally {
        await closeRouted(ctx);
    }
}

/** By touch: each press goes where it says, and none of them turns sharing off. */
async function byTouch(page, pc, size) {
    const problems = helpLinkProblems(await page.evaluate(measureHelpLink));
    await page.locator('.share-i').tap();
    await reach('Help from the i', () => see(page, '.share-help [aria-expanded="true"]'));
    await page.goBack();
    await reach('Share again', () => see(page, '.share-i'));
    await page.getByRole('button', { name: ADD, exact: true }).tap();
    await reach('Add a device', () => see(page, '.add-view .share-qr'));
    await page.waitForTimeout(300);
    problems.push(...addPageProblems(await page.evaluate(measureAdd), size.whole));
    const done = page.getByRole('button', { name: 'Done', exact: true });
    await done.scrollIntoViewIfNeeded();
    await done.tap();
    await reach('Share after Done', () => see(page, '.share-i'));
    await rowOf(page, 1).tap();
    await page.getByRole('button', { name: 'Rename', exact: true }).tap();
    await reach('the name field', () => see(page, '.device-rename input'));
    problems.push(...renameProblems(await page.evaluate(measureRename)));
    await page.locator('.device-rename button', { hasText: 'Cancel' }).tap();
    await reach('the row without its field', () => see(page, '.device-actions'));
    if (pc.turnedOff > 0) problems.push('a press on the i turned sharing off');
    if (pc.renames.length > 0) problems.push('Cancel saved a name');
    return problems;
}

/** By the arrows and Enter, or a controller's: every step lands where the eye would go. */
async function byHand(page, pc, size, hand) {
    const problems = [];
    const act = what => HANDS[hand](page, what);
    const lands = async (what, wanted) =>
        problems.push(...focusProblems(what, wanted, await page.evaluate(focused)));
    const opens = async (what, selector) => {
        await page.waitForTimeout(QUIET_MS);
        await act('press');
        /* what went wrong on the way is said too: it is often why the press opened nothing */
        const before = problems.length > 0 ? `${what}, after ${problems.join('; ')},` : what;
        await reach(before, () => see(page, selector));
        await page.waitForTimeout(200);
    };
    await page.getByRole('switch', { name: SWITCH }).focus();
    await act('down');
    await lands('Down from the switch', HELP);
    await opens('Help from the i', '.share-help [aria-expanded="true"]');
    await lands('Help, opened', HELP);
    await act('back');
    await reach('Share again', () => see(page, '.share-i'));
    await page.waitForTimeout(200);
    await lands('back from Help', HELP);
    await act('down');
    await lands('Down from the i', ADD);
    await opens('Add a device', '.add-view .share-qr');
    await lands('Add a device, opened', 'Done');
    if (size.whole.includes('Done'))
        problems.push(...addPageProblems(await page.evaluate(measureAdd), size.whole));
    await opens('Share after Done', '.share-i');
    await lands('after Done', ADD);
    await act('down');
    await act('down');
    await opens('the second device, opened', '.device-actions');
    await act('down');
    /* the row is as wide as the page, so Down lands on the button under its middle */
    const moves = ['left', 'left', 'up'];
    while (moves.length > 0 && (await page.evaluate(focused)).name !== 'Rename')
        await act(moves.shift());
    await lands('from the opened row to Rename', 'Rename');
    await opens('the name field', '.device-rename input');
    await page.keyboard.type('Gone');
    await act('back');
    await reach('the row without its field', () => see(page, '.device-actions'));
    await page.waitForTimeout(200);
    await lands('back from the field', 'Rename');
    if ((await titleOf(page)) !== 'Share with another device')
        problems.push('back from the name field left Share');
    if (pc.renames.length > 0) problems.push('back from the name field saved it');
    await opens('the name field again', '.device-rename input');
    await page.keyboard.type(NAMED);
    /* the field takes its own Left and Right; Down goes to the buttons under it */
    await act('down');
    if ((await page.evaluate(focused)).name !== 'Save') await act('right');
    await lands('from the field to Save', 'Save');
    await act('press');
    await reach('the name on its row', () =>
        rowOf(page, 1).filter({ hasText: NAMED }).waitFor({ state: 'visible' }),
    );
    if (pc.turnedOff > 0) problems.push('sharing was turned off on the way');
    return problems;
}

/** The code at a window it is only looked at in. */
const look = (browser, at, size) =>
    onShare(browser, at, size, async page => {
        await page.getByRole('button', { name: ADD, exact: true }).click();
        await reach('Add a device', () => see(page, '.add-view .share-qr'));
        await page.waitForTimeout(300);
        return page.evaluate(measureAdd);
    });

const WAYS = {
    touch: byTouch,
    keyboard: (page, pc, size) => byHand(page, pc, size, 'keyboard'),
    controller: (page, pc, size) => byHand(page, pc, size, 'controller'),
};

/** Share, Add a device and Help, worked every way at every size, in each engine given. */
export async function checkAddDevice(engines, { game, port, expect }) {
    const run = async (label, problemsOf) => {
        try {
            const problems = await problemsOf();
            expect(label, problems.length === 0, problems.join('; '));
        } catch (err) {
            expect(label, false, err.message);
        }
    };
    const at = { game, port };
    for (const [engine, browser] of Object.entries(engines)) {
        for (const size of SIZES)
            for (const [way, work] of Object.entries(WAYS))
                await run(`${game}, Share at ${size.name} by ${way}, ${engine}`, () =>
                    onShare(browser, at, size, (page, pc) => work(page, pc, size)),
                );
        for (const size of LOOKS)
            await run(`${game}, Add a device's code at ${size.name}, ${engine}`, async () =>
                qrProblems((await look(browser, at, size)).qr),
            );
        await run(`${game}, Add a device on a TV, ${engine}`, async () => {
            const deck = await look(browser, at, SIZES.at(-1));
            const tv = await look(browser, at, TV);
            const problems = addPageProblems(tv, ALL_PARTS);
            if (!(tv.digitPx > deck.digitPx))
                problems.push(
                    `the digits are ${tv.digitPx} px on a TV, no larger than ${deck.digitPx}`,
                );
            return problems;
        });
    }
}
