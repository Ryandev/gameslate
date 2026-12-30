#!/usr/bin/env node
/*
 * Offline check of "Build the maps for <game>?" (docs/specs/first-run.md, FIRSTRUN-10, 13) at a
 * phone (390 px), an iPad (820 x 1180) and a short laptop (1280 x 480), in the real built CSS, with
 * Chromium. The real question is drawn over a page with the PC's answers stood in for, in two
 * looks: for a screen that may change plugins (the scrolling pop-up the share sheet uses) and for
 * one that may not (one line on the Map, no buttons). Twenty-four folders and a very long title make it tall,
 * so a pop-up that does not scroll fails on the short laptop. Measured with getBoundingClientRect: the pop-up lies
 * inside the screen, every button can be scrolled into the pop-up and the screen, buttons are a
 * finger's size (44 px), nothing is wider than the card, and a long game title does not push the
 * card off the screen. No baseline is touched. Run `yarn build:web` first, then
 * `node tools/ui-check-build-question.mjs`.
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
import { BuildQuestion } from './packages/web/src/panels/BuildQuestion.tsx';
import { MapQuestionNote } from './packages/web/src/panels/MapQuestionNote.tsx';
import { questionFor } from './packages/web/src/panels/buildQuestionRules.ts';
import { questionData, questionGame, questionPlugin } from './packages/web/src/testing/buildQuestion.ts';

const TITLE = 'A Very Long Game Title That Keeps Going: The Return of the Unbreakable-Word-Without-Spaces-At-All';
window.show = mayChange => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    document.body.append(host);
    /* every folder is drawn, on this PC or not (FIRSTRUN-93, 94): half of these are not */
    const places = Array.from({ length: 24 }, (_, i) => ({ folder: '~/Games/a-folder-' + i, sub: i % 5 === 0 ? 'mods' : null, files: ['*.o2r', '*.z64'], here: i % 2 === 0 }));
    const sources = places.map(p => ({ label: 'The ROM', folder: p.folder, blocked: false }));
    const plugin = questionPlugin({
        games: [questionGame({ title: TITLE, sources })],
        files: { ...questionPlugin().files, places },
    });
    const facts = questionFor({ data: questionData(plugin, { home: '/home/user' }), gameId: 'oot', reading: true, consent: null });
    const noop = async () => {};
    flushSync(() => createRoot(host).render(
        <div style={{ minHeight: '100vh' }}>
            <p>A running game's page</p>
            {mayChange
                ? <BuildQuestion facts={facts} api={{ acceptFiles: noop, enableMaps: noop, startJob: noop, buildAnswer: noop, answerFolder: noop, listPlugins: noop }} />
                : <MapQuestionNote said={facts} onOpenPlugin={noop} />}
        </div>));
};
`;

async function script() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'build-question.tsx',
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
    const modal = document.querySelector('.build-question, .build-question-note');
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
        folders: modal.querySelectorAll('.file-group li').length,
        wider: [...modal.querySelectorAll('*')]
            .filter(el => el.getBoundingClientRect().right > r.right + 1)
            .map(el => el.className || el.tagName),
    };
}

function judgeButtons(at, mayChange, m) {
    const bad = [];
    const names = m.reach.map(b => b.name);
    const want = mayChange ? ['Build maps', 'Not now'] : [];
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

function judge(at, mayChange, m) {
    if (m === null) return [`${at}: no question drawn`];
    const bad = [];
    if (m.popup !== mayChange)
        bad.push(`${at}: ${m.popup ? 'a pop-up' : 'in the page'}, wanted the other`);
    if (m.left < -1 || m.right > m.vw + 1)
        bad.push(`${at}: runs off the screen's width (${m.left}..${m.right} of ${m.vw})`);
    if (m.popup && (m.top < -1 || m.bottom > m.vh + 1))
        bad.push(`${at}: the pop-up runs off the screen (${m.top}..${m.bottom} of ${m.vh})`);
    /* FIRSTRUN-93: none folded or counted */
    if (mayChange && m.folders !== 24) bad.push(`${at}: ${m.folders} of 24 folders drawn`);
    if (m.wider.length > 0) bad.push(`${at}: wider than the card: ${m.wider.join(', ')}`);
    bad.push(...judgeButtons(at, mayChange, m));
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
            for (const mayChange of [true, false]) {
                await page.evaluate(c => window.show(c), mayChange);
                measured++;
                failures.push(
                    ...judge(
                        `${win.name}, ${mayChange ? 'may answer' : 'may not answer'}`,
                        mayChange,
                        await page.evaluate(measure),
                    ),
                );
            }
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-build-question: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-build-question: ${measured} looks measured: the question fits, its buttons are reachable and a finger's size (FIRSTRUN-10, 13)`,
    );
}

await main();
