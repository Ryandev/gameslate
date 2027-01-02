#!/usr/bin/env node
/*
 * Offline check of "What's new" in Settings → Updates (docs/specs/updates.md, UPDATES-42, 44), in the built CSS
 * with the app's own typeface, in Chromium and WebKit, on two phones, an iPad, a laptop's window and a TV: it is shut
 * at first with Check now in view, opens and shuts by keys with its focus ring inside the row, and the areas' names
 * stand apart from their bullets. `--out <folder>` keeps a picture of each; `--and-css <rules>` adds rules to the
 * built CSS, to prove that a breakage fails. Run `yarn build:web` first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { arg, ASSETS, bundleScene, inEachEngine, openScene, ROOT } from './ui-check-scene.mjs';

const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const WINDOWS = [
    { width: 360, height: 780 },
    { width: 390, height: 844 },
    { width: 412, height: 915 },
    { width: 820, height: 1180 },
    { width: 1280, height: 720 },
    /* a TV */
    { width: 1920, height: 1080 },
];
const TAP_PX = 44;
/* the card's own space above and below (UPDATES-42): the Help card's rule, loaded later, took the top away */
const CARD_MARGIN_PX = 10;
const BULLETS_EACH = 10;

/* Settings → Updates after an update, with the notes of a release as long as 2.7.0's */
const AREAS = ['Building maps', 'Connecting a phone or tablet', 'Everywhere in Mabel', 'The Map'];
const RELEASED = [
    'Mabel and its plugins keep themselves up to date.',
    `Do this first: ${'Build the maps of these games again from the cog. '.repeat(8)}`,
    ...AREAS.map(
        name =>
            `${name}:\n${'- A change a player notices, told in a line.\n'.repeat(BULLETS_EACH)}`,
    ),
].join('\n\n');
const PLUGINS_CHECKED = { on: true, lastCheckAt: 1, lastSuccessAt: 1, failure: null };
const UPDATED = {
    updater: true,
    installed: '2.7.0',
    on: true,
    lastCheckAt: 1,
    status: { kind: 'up-to-date' },
    staged: null,
    installedNotes: RELEASED,
    plugins: PLUGINS_CHECKED,
};

const NETWORK = {
    lan: false,
    fixed: false,
    link: null,
    pcOs: 'other',
    windowsGames: true,
    here: true,
    problem: null,
};

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { NetworkProvider } from './packages/web/src/panels/NetworkSwitch.tsx';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';
import { listProps } from './tools/ui-check-settings-list-fixture.mjs';

window.history.replaceState(null, '', '#settings/updates');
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

/* in the page: the notes' button and its ring, what stands under it, and where Check now is */
const measureNotes = () => {
    const button = document.querySelector('.update-notes button');
    const check = [...document.querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Check now',
    );
    const ring = button && window.getComputedStyle(button);
    const drawn = el => {
        const { fontSize, fontWeight } = window.getComputedStyle(el);
        return { text: el.textContent, size: parseFloat(fontSize), weight: Number(fontWeight) };
    };
    const all = some => [...document.querySelectorAll(`.update-notes .unpaired-answer ${some}`)];
    return {
        open: button?.getAttribute('aria-expanded'),
        height: button?.getBoundingClientRect().height,
        ringReach: ring && parseFloat(ring.outlineWidth) + parseFloat(ring.outlineOffset),
        ringDrawn: ring?.outlineStyle === 'solid',
        checkNow: check?.getBoundingClientRect().bottom,
        headings: all('h4').map(drawn),
        bullets: all('li').map(drawn),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        margins: (() => {
            const card = window.getComputedStyle(document.querySelector('.update-notes'));
            return { top: parseFloat(card.marginTop), bottom: parseFloat(card.marginBottom) };
        })(),
    };
};

function shutProblems(shut, windowHeight) {
    const out = [];
    if (shut.open !== 'false' || shut.bullets.length > 0) out.push('the notes stand open at first');
    if (!(shut.height >= TAP_PX)) out.push(`the button is ${shut.height}px high`);
    if (!(shut.checkNow <= windowHeight)) out.push('Check now is out of view');
    if (shut.margins.top !== CARD_MARGIN_PX || shut.margins.bottom !== CARD_MARGIN_PX)
        out.push(
            `the card has ${shut.margins.top}px above and ${shut.margins.bottom}px below, not ${CARD_MARGIN_PX}px`,
        );
    return out;
}

function openProblems(open) {
    const out = [];
    if (open.open !== 'true') out.push("down and Enter don't open it");
    if (!open.ringDrawn || open.ringReach > 0)
        out.push(`its focus ring reaches ${open.ringReach}px over what is beside it`);
    const names = open.headings.map(({ text }) => text);
    if (names.join() !== AREAS.join()) out.push(`the headings are ${JSON.stringify(names)}`);
    if (open.bullets.length !== AREAS.length * BULLETS_EACH)
        return [...out, `${open.bullets.length} bullets`];
    const [bullet] = open.bullets;
    const alike = open.headings.filter(
        ({ size, weight }) => size < bullet.size || weight <= bullet.weight,
    );
    out.push(...alike.map(({ text }) => `"${text}" looks like a bullet`));
    if (open.overflow > 0) out.push(`the page is ${open.overflow}px wider than the window`);
    return out;
}

async function checkNotes(page, shotAt) {
    await page.waitForSelector('.update-notes button');
    const shut = shutProblems(await page.evaluate(measureNotes), page.viewportSize().height);
    if (shotAt) await page.screenshot({ path: shotAt('shut') });
    /* to it by the arrows, as a controller's come, from the switch above it */
    await page.getByRole('switch').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    const open = openProblems(await page.evaluate(measureNotes));
    if (shotAt) await page.screenshot({ path: shotAt('open') });
    await page.keyboard.press('Enter');
    const after = await page.evaluate(measureNotes);
    return [...shut, ...open, ...(after.open === 'false' ? [] : ["Enter doesn't shut it"])];
}

async function main() {
    const made = {
        sheet: builtStylesheet(ASSETS, SRC_CSS) + (arg('--and-css') ?? ''),
        live: await bundleScene(ENTRY, 'update-notes.tsx'),
        api: { '/api/network': NETWORK, '/api/updates': UPDATED },
    };
    const out = arg('--out');
    if (out) fs.mkdirSync(out, { recursive: true });
    const failures = [];
    const engines = await inEachEngine(async (browser, engine) => {
        for (const win of WINDOWS) {
            const at = `${engine}-${win.width}`;
            const shotAt = out && (name => path.join(out, `update-notes-${at}-${name}.png`));
            const page = await openScene(browser, win, made);
            const wrong = await checkNotes(page, shotAt);
            failures.push(...wrong.map(line => `${at}: ${line}`));
            await page.close();
        }
    });
    if (failures.length > 0) {
        console.error(
            `ui-check-update-notes: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(
        `ui-check-update-notes: ${WINDOWS.length} widths measured in ${engines.join(' and ')}`,
    );
}

await main();
