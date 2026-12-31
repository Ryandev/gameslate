#!/usr/bin/env node
/*
 * Offline check of the Connect a phone or tablet card on the PC's own page (docs/specs/first-run.md,
 * FIRSTRUN-01, 07, 08), at a phone (390 px) and an iPad (820 x 1180), in the real built CSS, with
 * Chromium. The real card is drawn on the real empty page (NoGameSteps) with the PC's answers
 * stood in for, in its three looks: the button with what it does said first, the code, and the
 * code with "A device connected." and Done. Measured with getBoundingClientRect: the card fits the
 * screen's width, its words are all drawn, the button and Done are a finger's size (44 px), the QR
 * code is big enough to scan and square, and nothing is wider than the card. No screenshot is
 * taken, so no baseline is touched. Run `yarn build:web` first, then `node tools/ui-check-connect.mjs`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');

const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
/* a laptop with its browser's bars: the card's buttons must stay reachable on a short window */
const SHORT = { name: 'short laptop', width: 1280, height: 480 };
/* set to a folder to keep a picture of each look, for the maintainer's eye */
const SHOTS = process.env.MABEL_CONNECT_SHOTS ?? null;
const FINGER_PX = 44;
const QR_MIN_PX = 150;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { NoGameSteps } from './packages/web/src/banners/NoGameSteps.tsx';
import { ConnectPopup } from './packages/web/src/panels/ConnectCard.tsx';

const OFF = { lan: false, fixed: false, link: null, pcOs: 'windows', here: true, problem: null };
const ON = { lan: true, fixed: false, link: 'https://a-gaming-pc-with-a-long-name.local:4310/',
    addressLink: 'http://192.168.100.250:4310/', secureLink: 'https://a-gaming-pc-with-a-long-name.local:4310/',
    authority: null, checkProblem: null, pcOs: 'windows', here: true, problem: null };
const PC = { asker: 'pc', devices: [], pending: [], main: 'pc' };
let root = null;
window.mount = async (network, away) => {
    window.fetch = () => Promise.resolve(new Response(JSON.stringify(network)));
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const draw = n => flushSync(() => root.render(
        <div id="scene" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
            <NoGameSteps pairing={PC} away={n} />
        </div>));
    draw(0);
    await new Promise(r => setTimeout(r, 50));
    draw(away);
    await new Promise(r => setTimeout(r, 50));
    /* the empty page offers the small button, whether or not a device is paired (FIRSTRUN-01): the card is what is measured */
    document.querySelector('.connect-small')?.click();
    await new Promise(r => setTimeout(r, 50));
};
window.popup = async network => {
    window.fetch = () => Promise.resolve(new Response(JSON.stringify(network)));
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const draw = n => flushSync(() => root.render(
        <div style={{ minHeight: '100vh' }}>
            <p>A running game's page</p>
            <ConnectPopup pairing={PC} away={n} onClose={() => {}} />
        </div>));
    draw(0);
    await new Promise(r => setTimeout(r, 100));
    draw(1);
    await new Promise(r => setTimeout(r, 50));
};
window.states = { OFF, ON };
`;

async function script() {
    const out = await build({
        stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'tsx', sourcefile: 'connect.tsx' },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"', __MABEL_VERSION__: '"check"' },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/* runs in the page: what the card drew and how big */
function measure() {
    const card = document.querySelector('.connect-card');
    if (!card) return null;
    const box = el => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height, left: r.left, right: r.right };
    };
    const qr = card.querySelector('.share-qr');
    return {
        card: box(card),
        view: document.documentElement.clientWidth,
        buttons: [...card.querySelectorAll('button')].map(b => ({
            name: b.textContent.trim(),
            ...box(b),
        })),
        qr: qr ? { ...box(qr), top: qr.getBoundingClientRect().top } : null,
        status: card.querySelector('[role="status"]')?.textContent ?? null,
        statusTop: card.querySelector('[role="status"]')?.getBoundingClientRect().top ?? null,
        aboutOpen: card.querySelector('details.connect-about')?.open ?? null,
        scan: card.querySelector('.connect-scan')?.textContent ?? null,
        wider: [...card.querySelectorAll('*')]
            .filter(el => el.getBoundingClientRect().right > card.getBoundingClientRect().right + 1)
            .map(el => el.className || el.tagName),
        text: card.textContent,
    };
}

const WANT = {
    before: { qr: false, buttons: ['Connect a phone or tablet'], status: false },
    code: { qr: true, buttons: ['Turn off'], status: false },
    joined: { qr: true, buttons: ['Turn off', 'Done'], status: true },
};
/* the card is wide enough for the buttons to sit beside the code from here (FIRSTRUN-01) */
const WIDE_PX = 640;

/* what is wrong with the code screen's layout (FIRSTRUN-01), as a list of lines */
function judgeCode(at, want, m) {
    const bad = [];
    if (want.qr && m.aboutOpen !== false) bad.push(`${at}: "About this connection" is not closed`);
    if (want.qr && m.scan !== "Scan this with your phone's camera")
        bad.push(`${at}: the scan line is "${m.scan}"`);
    if (want.status && m.qr && m.statusTop !== null && m.statusTop > m.qr.top)
        bad.push(`${at}: "A device connected." is not above the code`);
    if (want.qr && m.view >= WIDE_PX) {
        const turnOff = m.buttons.find(b => b.name === 'Turn off');
        if (turnOff && m.qr && turnOff.left < m.qr.right - 1)
            bad.push(`${at}: Turn off is under the code, not beside it`);
    }
    return bad;
}

/* what is wrong with one look, as a list of lines */
function judge(at, want, m) {
    if (m === null) return [`${at}: no card drawn`];
    const bad = [];
    if (m.card.right > m.view + 1 || m.card.left < -1)
        bad.push(
            `${at}: the card runs off the screen (${m.card.left}..${m.card.right} of ${m.view})`,
        );
    if (m.wider.length > 0) bad.push(`${at}: wider than the card: ${m.wider.join(', ')}`);
    const names = m.buttons.map(b => b.name);
    if (JSON.stringify(names) !== JSON.stringify(want.buttons))
        bad.push(`${at}: buttons ${names.join(' | ')}, wanted ${want.buttons.join(' | ')}`);
    for (const b of m.buttons)
        if (b.h < FINGER_PX - 0.5)
            bad.push(`${at}: "${b.name}" is ${b.h}px tall, under a finger's ${FINGER_PX}`);
    if (want.qr !== (m.qr !== null)) bad.push(`${at}: the code is ${m.qr ? 'drawn' : 'missing'}`);
    if (m.qr && (m.qr.w < QR_MIN_PX || Math.abs(m.qr.w - m.qr.h) > 1))
        bad.push(`${at}: the code is ${m.qr.w} x ${m.qr.h}, wanted square and over ${QR_MIN_PX}`);
    bad.push(...judgeCode(at, want, m));
    if (want.status !== (m.status !== null))
        bad.push(`${at}: "A device connected." ${m.status ? 'shown' : 'missing'}`);
    return bad;
}

/* runs in the page: over a running game the card is a pop-up that scrolls; every button must
 * be inside the screen once it is scrolled to the end, and the pop-up itself inside the screen */
function measurePopup() {
    const modal = document.querySelector('.connect-modal');
    if (!modal) return null;
    const vh = window.innerHeight;
    const r = modal.getBoundingClientRect();
    const scrolls = modal.scrollHeight > modal.clientHeight + 1;
    const reach = [...modal.querySelectorAll('button')].map(b => {
        b.scrollIntoView({ block: 'nearest' });
        const q = b.getBoundingClientRect();
        const m = modal.getBoundingClientRect();
        return {
            name: b.textContent.trim(),
            ok: q.top >= m.top - 1 && q.bottom <= m.bottom + 1 && q.bottom <= vh + 1 && q.top >= -1,
        };
    });
    return { top: r.top, bottom: r.bottom, vh, scrolls, reach };
}

/* what is wrong with the pop-up on one window, as a list of lines */
function judgePopup(at, m) {
    if (m === null) return [`${at}: no pop-up drawn`];
    const bad = [];
    if (m.top < -1 || m.bottom > m.vh + 1)
        bad.push(`${at}: the pop-up runs off the screen (${m.top}..${m.bottom} of ${m.vh})`);
    for (const b of m.reach)
        if (!b.ok) bad.push(`${at}: "${b.name}" can't be reached on the screen`);
    if (m.reach.length < 2) bad.push(`${at}: only ${m.reach.length} buttons found`);
    return bad;
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_CSS);
    const live = await script();
    const failures = [];
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${sheet}</style></head><body></body></html>`,
            );
            await page.addScriptTag({ content: live });
            for (const [look, state, screens] of [
                ['before', 'OFF', 0],
                ['code', 'ON', 0],
                ['joined', 'ON', 1],
            ]) {
                await page.evaluate(
                    ([s, n]) => window.mount(window.states[s], n),
                    [state, screens],
                );
                const m = await page.evaluate(measure);
                measured++;
                if (SHOTS)
                    await page.screenshot({ path: path.join(SHOTS, `${win.name}-${look}.png`) });
                failures.push(...judge(`${win.name}, ${look}`, WANT[look], m));
            }
            await page.close();
        }
        for (const win of [...WINDOWS, SHORT]) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            await page.setContent(
                `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${sheet}</style></head><body></body></html>`,
            );
            await page.addScriptTag({ content: live });
            await page.evaluate(s => window.popup(window.states[s]), 'ON');
            measured++;
            if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${win.name}-popup.png`) });
            failures.push(
                ...judgePopup(`${win.name}, pop-up over a game`, await page.evaluate(measurePopup)),
            );
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(`ui-check-connect: ${failures.length} failures\n  ${failures.join('\n  ')}`);
        process.exit(1);
    }
    console.log(
        `ui-check-connect: ${measured} looks measured: the card fits, its buttons are a finger's size, the code is scannable (FIRSTRUN-01, 07, 08)`,
    );
}

await main();
