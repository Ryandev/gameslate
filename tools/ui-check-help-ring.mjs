#!/usr/bin/env node
/*
 * Offline check of the focus ring on a question of Settings → Help (docs/specs/steam-entry.md,
 * STEAMENTRY-03): the card round the questions clips what is drawn outside it (`overflow: hidden`), so
 * a ring 3 px outside a question is cut off at its sides. Each question is focused by the keyboard, in
 * the built CSS, in Chromium and WebKit, on a phone and an iPad; what the ring paints, the outline and
 * the band round it, must lie inside the card's clip on all four sides. A run that focused no question
 * fails, and says so. `--out <folder>` keeps a picture of each question focused. Run `yarn build:web` first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { arg, ASSETS, bundleScene, inEachEngine, openScene, ROOT } from './ui-check-scene.mjs';

const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const WINDOWS = [
    { width: 390, height: 844 },
    { width: 820, height: 1180 },
];
/* a ring's edge may be this far past the clip before it counts as cut: rounding of a fraction of a pixel */
const SLACK_PX = 0.5;
const QUESTIONS = 10;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';
import { listProps } from './tools/ui-check-settings-list-fixture.mjs';
import { NetworkProvider } from './packages/web/src/panels/NetworkSwitch.tsx';

history.replaceState(null, '', '#settings/help');
const host = document.createElement('div');
host.id = 'root';
document.body.append(host);
flushSync(() =>
    createRoot(host).render(
        <NetworkProvider told={null}>
            <SettingsPage {...listProps(true)} />
        </NetworkProvider>,
    ),
);
`;

const SHARING = {
    lan: true,
    fixed: false,
    link: 'http://a-gaming-pc.local:4310/',
    addressLink: 'http://192.168.1.250:4310/',
    secureLink: 'https://a-gaming-pc.local:4310/',
    authority: {
        fingerprint: Array(16).fill('A1B2').join(' '),
        validUntil: '2046-12-13',
        endsEarly: false,
    },
    checkProblem: null,
    pcOs: 'other',
    here: true,
    problem: null,
};

/** In the page: the question in focus, what its ring paints, and the clip of the card it stands in. */
const measureRing = () => {
    const el = document.activeElement;
    if (!el?.matches('.share-help .unpaired-question')) return null;
    const card = el.closest('.share-help');
    const style = window.getComputedStyle(el);
    const cardStyle = window.getComputedStyle(card);
    const box = el.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    const offset = Number.parseFloat(style.outlineOffset);
    const outline =
        style.outlineStyle === 'none' ? 0 : offset + Number.parseFloat(style.outlineWidth);
    /* the band is a shadow: only one drawn outside the box reaches past it (an inset one lies inside) */
    const spread =
        style.boxShadow.includes('inset') || style.boxShadow === 'none'
            ? 0
            : Number.parseFloat((style.boxShadow.match(/-?[\d.]+px/g) ?? [])[3] ?? '0');
    const reach = Math.max(0, outline, spread);
    /* what overflow clips is the card's padding box, inside its border */
    const clips = cardStyle.overflow !== 'visible';
    return {
        name: el.textContent.trim(),
        reach,
        painted: {
            left: box.left - reach,
            right: box.right + reach,
            top: box.top - reach,
            bottom: box.bottom + reach,
        },
        clip: clips
            ? {
                  left: cardBox.left + card.clientLeft,
                  right: cardBox.left + card.clientLeft + card.clientWidth,
                  top: cardBox.top + card.clientTop,
                  bottom: cardBox.top + card.clientTop + card.clientHeight,
              }
            : null,
    };
};

/** What is cut off: the sides where the ring's painted box lies past the clip. */
function cutSides({ painted, clip }) {
    if (clip === null) return [];
    const sides = [];
    if (painted.left < clip.left - SLACK_PX)
        sides.push(`left by ${(clip.left - painted.left).toFixed(1)}px`);
    if (painted.right > clip.right + SLACK_PX)
        sides.push(`right by ${(painted.right - clip.right).toFixed(1)}px`);
    if (painted.top < clip.top - SLACK_PX)
        sides.push(`top by ${(clip.top - painted.top).toFixed(1)}px`);
    if (painted.bottom > clip.bottom + SLACK_PX)
        sides.push(`bottom by ${(painted.bottom - clip.bottom).toFixed(1)}px`);
    return sides;
}

/** Tabs through the page to each question in turn, as a keyboard does: what is wrong, by question. */
async function checkQuestions(page, at, shotAt) {
    const out = [];
    const seen = [];
    await page.waitForSelector('.share-help .unpaired-question');
    await page.evaluate(() => document.activeElement?.blur());
    for (let presses = 0; presses < 80 && seen.length < QUESTIONS; presses++) {
        await page.keyboard.press('Tab');
        const ring = await page.evaluate(measureRing);
        if (ring === null || seen.includes(ring.name)) continue;
        seen.push(ring.name);
        if (seen.length === 1 && shotAt) await page.screenshot({ path: shotAt('first') });
        const cut = cutSides(ring);
        if (cut.length > 0)
            out.push(`${at}: the ring on "${ring.name}" is cut off at its ${cut.join(', ')}`);
    }
    if (seen.length < QUESTIONS)
        out.push(
            `${at}: only ${seen.length} of ${QUESTIONS} questions were reached by the keyboard`,
        );
    return out;
}

async function main() {
    const made = {
        sheet: builtStylesheet(ASSETS, SRC_CSS) + (arg('--and-css') ?? ''),
        live: await bundleScene(ENTRY, 'help-ring.tsx'),
    };
    const out = arg('--out');
    if (out) fs.mkdirSync(out, { recursive: true });
    const failures = [];
    const engines = await inEachEngine(async (browser, engine) => {
        for (const win of WINDOWS) {
            const at = `${engine} ${win.width}x${win.height}`;
            const page = await openScene(browser, win, {
                ...made,
                api: { '/api/network': SHARING, '/api/updates': { updater: false } },
            });
            const shotAt =
                out && (name => path.join(out, `help-ring-${engine}-${win.width}-${name}.png`));
            failures.push(...(await checkQuestions(page, at, shotAt)));
            await page.close();
        }
    });
    if (failures.length > 0) {
        console.error(
            `ui-check-help-ring: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-help-ring: ${QUESTIONS} questions, ${WINDOWS.length} widths, ring inside the card in ${engines.join(' and ')}`,
    );
}

await main();
