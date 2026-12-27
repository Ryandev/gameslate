#!/usr/bin/env node
/*
 * Offline check of the read question's pop-up "Read <game>?" (docs/specs/first-run.md, FIRSTRUN-16)
 * at a phone (390 px), an iPad (820 x 1180) and a short laptop (1280 x 480), in the real built CSS,
 * with Chromium. The real dialog is drawn over a page with a very long game title and a long file
 * path, so a pop-up that does not scroll fails on the short laptop. Measured with
 * getBoundingClientRect: the pop-up lies inside the screen, Allow, Not now and Never can be
 * scrolled into the pop-up and the screen and are a finger's size (44 px), and nothing is wider than
 * the card. No baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-read-question.mjs`.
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
    { name: 'short laptop', width: 1280, height: 480 },
];
const FINGER_PX = 44;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ReadQuestion } from './packages/web/src/panels/ReadQuestion.tsx';
import { prompt } from './packages/web/src/testing/consent.ts';

const TITLE = 'A Very Long Game Title That Keeps Going: The Return of the Unbreakable-Word-Without-Spaces-At-All';
window.show = () => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.append(host);
    const long = prompt({
        game: { id: 'g', name: TITLE },
        file: '~/Games/' + 'a-very-long-folder-name/'.repeat(12) + 'game.elf',
    });
    flushSync(() => createRoot(host).render(
        <div style={{ minHeight: '100vh' }}>
            <p>A running game's page</p>
            <ReadQuestion prompt={long} onAnswer={async () => {}} />
        </div>));
};
`;

async function script() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'read-question.tsx',
        },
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

/* runs in the page */
function measure() {
    const modal = document.querySelector('.read-question');
    if (!modal) return null;
    const vh = window.innerHeight;
    const vw = document.documentElement.clientWidth;
    const r = modal.getBoundingClientRect();
    const reach = [...modal.querySelectorAll('button')].map(b => {
        b.scrollIntoView({ block: 'nearest' });
        const q = b.getBoundingClientRect();
        const m = modal.getBoundingClientRect();
        return {
            name: b.textContent.trim(),
            h: q.height,
            ok: q.top >= m.top - 1 && q.bottom <= m.bottom + 1 && q.bottom <= vh + 1 && q.top >= -1,
        };
    });
    return {
        popup: modal.getAttribute('role') === 'dialog',
        top: r.top,
        bottom: r.bottom,
        left: r.left,
        right: r.right,
        vh,
        vw,
        reach,
        wider: [...modal.querySelectorAll('*')]
            .filter(el => el.getBoundingClientRect().right > r.right + 1)
            .map(el => el.className || el.tagName),
    };
}

function judgeButtons(at, m) {
    const bad = [];
    const names = m.reach.map(b => b.name);
    const want = ['Allow', 'Not now', 'Never'];
    if (JSON.stringify(names) !== JSON.stringify(want))
        bad.push(
            `${at}: buttons ${names.join(' | ') || 'none'}, wanted ${want.join(' | ') || 'none'}`,
        );
    for (const b of m.reach) {
        if (!b.ok) bad.push(`${at}: "${b.name}" can't be reached on the screen`);
        if (b.h < FINGER_PX - 0.5)
            bad.push(`${at}: "${b.name}" is ${b.h}px tall, under a finger's ${FINGER_PX}`);
    }
    return bad;
}

function judge(at, m) {
    if (m === null) return [`${at}: no question drawn`];
    const bad = [];
    if (!m.popup) bad.push(`${at}: in the page, wanted a pop-up`);
    if (m.left < -1 || m.right > m.vw + 1)
        bad.push(`${at}: runs off the screen's width (${m.left}..${m.right} of ${m.vw})`);
    if (m.top < -1 || m.bottom > m.vh + 1)
        bad.push(`${at}: the pop-up runs off the screen (${m.top}..${m.bottom} of ${m.vh})`);
    if (m.wider.length > 0) bad.push(`${at}: wider than the card: ${m.wider.join(', ')}`);
    bad.push(...judgeButtons(at, m));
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
            await page.evaluate(() => window.show());
            measured++;
            failures.push(...judge(win.name, await page.evaluate(measure)));
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-read-question: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-read-question: ${measured} looks measured: the pop-up fits, its buttons are reachable and a finger's size (FIRSTRUN-16)`,
    );
}

await main();
