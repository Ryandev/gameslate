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
const FINGER_PX = 44;
const QR_MIN_PX = 150;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { NoGameSteps } from './packages/web/src/banners/NoGameSteps.tsx';

const OFF = { lan: false, fixed: false, link: null, pcOs: 'windows', here: true, problem: null };
const ON = { lan: true, fixed: false, link: 'https://a-gaming-pc-with-a-long-name.local:4310/',
    addressLink: 'http://192.168.100.250:4310/', secureLink: 'https://a-gaming-pc-with-a-long-name.local:4310/',
    authority: null, checkProblem: null, pcOs: 'windows', here: true, problem: null };
const PC = { asker: 'pc', devices: [], pending: [], main: 'pc' };
let root = null;
window.mount = async (network, screens) => {
    window.fetch = () => Promise.resolve(new Response(JSON.stringify(network)));
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const draw = n => flushSync(() => root.render(
        <div id="scene" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
            <NoGameSteps lastPlayed={null} pairing={PC} screens={n} />
        </div>));
    draw(1);
    await new Promise(r => setTimeout(r, 50));
    draw(screens);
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
        define: { 'process.env.NODE_ENV': '"production"' },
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
        qr: qr ? box(qr) : null,
        status: card.querySelector('[role="status"]')?.textContent ?? null,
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
    if (want.status !== (m.status !== null))
        bad.push(`${at}: "A device connected." ${m.status ? 'shown' : 'missing'}`);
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
                ['before', 'OFF', 1],
                ['code', 'ON', 1],
                ['joined', 'ON', 2],
            ]) {
                await page.evaluate(
                    ([s, n]) => window.mount(window.states[s], n),
                    [state, screens],
                );
                const m = await page.evaluate(measure);
                measured++;
                failures.push(...judge(`${win.name}, ${look}`, WANT[look], m));
            }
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
