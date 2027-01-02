#!/usr/bin/env node
/*
 * Offline check of the no-game page (docs/specs/shell.md, SHELL-57, 77, 78, 81; first-run.md,
 * FIRSTRUN-01) and of Settings → Help (settings.md, SETTINGS-846, 901), in the built CSS with
 * the app's own typeface, in Chromium and WebKit, on two phones, an iPad and a TV: every question is opened
 * in turn (the steps also by the line over the page that a game runs without Mabel, SHELL-85), and every control is a finger's size, clear of the next one, inside the window and with its
 * words unbroken. `--out <folder>` keeps a picture of each; `--and-css <rules>` adds rules to the built
 * CSS, to prove that a breakage fails. Run `yarn build:web` first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { contrast } from './css-colour.mjs';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { effectiveBackground, ringColours, RING_MIN_CONTRAST } from './ui-check-ring-judge.mjs';
import {
    arg,
    ASSETS,
    bundleScene,
    FONT,
    inEachEngine,
    openScene,
    ROOT,
    typefaceLoaded,
} from './ui-check-scene.mjs';

const SRC_CSS = path.join(ROOT, 'packages/web/src/styles.css');
const WINDOWS = [
    { width: 360, height: 780 },
    { width: 412, height: 915 },
    { width: 820, height: 1180 },
    /* a TV */
    { width: 1920, height: 1080 },
];
const TAP_PX = 44;
const TEXT_MIN_CONTRAST = 4.5;
const PICTURE_PX = 1240;
/* a line under an answer's bullets stands clear of them (PAIRING-146) */
const UNDER_LIST_PX = 8;
/* a word's letters stand closer than this; the space a flex gap puts between two halves is 6 px */
const LETTER_GAP_PX = 2;

const NO_GAME = ['Is my game supported?', 'How do I set up Mabel with my game?', 'Still stuck?'];

/* the PC's longest notice of a game started without Mabel: an emulator's, with a launcher of its own */
const NOTICE =
    "Launch The Legend of Zelda: Majora's Mask through Mabel to read it: in Steam, set its launch options to ~/.local/bin/mabel run -- %command% (for RPCS3, use ~/.local/bin/ps3-mabel <game folder>)";

const UNSAFE = 'The browser says it isn’t safe';
const HELP = [
    'How do I set up Mabel with my game?',
    'My game doesn’t show up',
    'Where are my maps?',
    'It won’t connect',
    UNSAFE,
    'Android won’t open the certificate',
    'Is it safe on public Wi-Fi?',
    'What is the primary device?',
    'What does Mabel read and send?',
    'Still stuck?',
];
/* what only a Windows PC's page says, by question */
const ON_WINDOWS = {
    'How do I set up Mabel with my game?': 'Nothing to set up',
    'It won’t connect': 'If Windows asks on the PC whether to allow Mabel, choose Allow',
};
/* the PC's own page while devices may connect, where Help says the most: the certificate too */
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

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { NoGameSteps } from './packages/web/src/banners/NoGameSteps.tsx';
import { SetupAskProvider } from './packages/web/src/banners/SetupAsk.tsx';
import { UnreadGameBanner } from './packages/web/src/banners/UnreadGameBanner.tsx';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';
import { listProps } from './tools/ui-check-settings-list-fixture.mjs';
import { NetworkProvider } from './packages/web/src/panels/NetworkSwitch.tsx';

const PC = { asker: 'pc', devices: [], pending: [], main: 'pc' };
const SCENES = {
    'no-game': () => <NoGameSteps pairing={PC} away={0} />,
    'not-launched': () => (
        <SetupAskProvider notice={${JSON.stringify(NOTICE)}}>
            <div className="fm-shell is-tabbed-shell">
                <UnreadGameBanner detail={${JSON.stringify(NOTICE)}} gameRunning={false} />
                <NoGameSteps pairing={PC} away={0} />
            </div>
        </SetupAskProvider>
    ),
    help: () => <SettingsPage {...listProps(true)} />,
};
let root;
window.mountScene = name => {
    root?.unmount();
    history.replaceState(null, '', name === 'help' ? '#settings/help' : '/');
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.id = 'root';
    document.body.append(host);
    root = createRoot(host);
    flushSync(() => root.render(<NetworkProvider told={null}>{SCENES[name]()}</NetworkProvider>));
};
`;

const network = pcOs => ({
    lan: false,
    fixed: false,
    link: null,
    pcOs,
    windowsGames: true,
    here: true,
    problem: null,
});

/** In the page: every control on it, and the halves of a word that stand apart. */
const measure = () => {
    const box = r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    /* a side of the switch is pressed by its whole label */
    const controls = [...document.querySelectorAll('button, a, label')];
    /* two texts side by side with no space written between them: how far apart they are drawn */
    const split = el => {
        const walk = document.createTreeWalker(el, window.NodeFilter.SHOW_TEXT);
        const texts = [];
        while (walk.nextNode()) texts.push(walk.currentNode);
        return texts.slice(1).flatMap((next, i) => {
            const before = texts[i];
            if (/\s$/.test(before.data) || /^\s/.test(next.data)) return [];
            const of = node => {
                const range = document.createRange();
                range.selectNodeContents(node);
                return [...range.getClientRects()];
            };
            const [a, b] = [of(before).at(-1), of(next)[0]];
            return a && b && Math.abs(a.top - b.top) < 4 ? [b.left - a.right] : [];
        });
    };
    const under = document.querySelector('.unpaired-answer ul + p');
    return {
        underList: under
            ? under.getBoundingClientRect().top -
              under.previousElementSibling.getBoundingClientRect().bottom
            : null,
        width: document.documentElement.clientWidth,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        controls: controls.map(el => ({
            text: el.textContent.trim(),
            box: box(el.getBoundingClientRect()),
            gaps: split(el),
        })),
        open: [...document.querySelectorAll('[aria-expanded="true"]')].map(b =>
            b.textContent.trim(),
        ),
    };
};

const apart = (a, b) =>
    a.right <= b.left + 0.5 ||
    b.right <= a.left + 0.5 ||
    a.bottom <= b.top + 0.5 ||
    b.bottom <= a.top + 0.5;

function judge(m, open) {
    const out = [];
    if (JSON.stringify(m.open) !== JSON.stringify(open))
        out.push(`the questions open are ${JSON.stringify(m.open)}`);
    if (open[0] === UNSAFE && m.underList === null) out.push('no certificate under the bullets');
    if (m.underList !== null && m.underList < UNDER_LIST_PX)
        out.push(`the line under the bullets is ${m.underList.toFixed(0)}px from them`);
    if (m.overflow > 0) out.push(`the page is ${m.overflow}px wider than the window`);
    m.controls.forEach((c, i) => {
        const [w, h] = [c.box.right - c.box.left, c.box.bottom - c.box.top];
        if (w < TAP_PX - 0.5 || h < TAP_PX - 0.5)
            out.push(`"${c.text}" is ${w.toFixed(0)}x${h.toFixed(0)}px to tap`);
        if (c.box.left < 0 || c.box.right > m.width) out.push(`"${c.text}" leaves the window`);
        for (const gap of c.gaps)
            if (gap > LETTER_GAP_PX)
                out.push(`"${c.text}" is broken by a space of ${gap.toFixed(1)}px`);
        for (const d of m.controls.slice(i + 1))
            if (!apart(c.box, d.box)) out.push(`"${c.text}" lies over "${d.text}"`);
    });
    return out;
}

/** SHELL-81: the small Connect button is in the middle, and the card it opens takes the focus. */
async function checkConnect(page) {
    const out = [];
    const off = await page.evaluate(() => {
        const r = document.querySelector('.connect-small')?.getBoundingClientRect();
        const whole = document.querySelector('.no-game-questions').getBoundingClientRect();
        return r ? (r.left + r.right) / 2 - (whole.left + whole.right) / 2 : null;
    });
    if (off === null) return ['no small Connect button'];
    if (Math.abs(off) > 1) out.push(`the Connect button is ${off.toFixed(0)}px off the middle`);
    await page.click('.connect-small');
    await page.waitForSelector('.connect-card');
    const focus = await page.evaluate(() => document.activeElement?.textContent ?? '');
    if (focus !== 'Connect a phone or tablet')
        out.push(`the card opened with the focus on "${focus.slice(0, 40)}"`);
    return out;
}

/** SHELL-85: the line's button opens the steps whole and in view, with the emulator's way first. */
async function checkShowMeHow(page, shot) {
    await page.evaluate(() => window.mountScene('not-launched'));
    await page.waitForTimeout(100);
    await page.getByRole('button', { name: 'Show me how' }).click();
    await page.waitForTimeout(100);
    if (shot) await page.screenshot({ path: shot });
    const out = judge(await page.evaluate(measure), [NO_GAME[1]]);
    const at = await page.evaluate(() => {
        const first = document.querySelector('.no-game-q-body .no-game-step-title');
        const line = document.querySelector('.not-launched').getBoundingClientRect();
        const box = first?.getBoundingClientRect();
        return {
            words: first?.textContent ?? null,
            seen: box !== undefined && box.top >= line.bottom && box.bottom <= window.innerHeight,
            focus: document.activeElement?.textContent ?? '',
        };
    });
    if (at.words !== 'In an emulator') out.push(`the steps begin with "${at.words}"`);
    if (!at.seen) out.push('the first step is out of view');
    if (at.focus !== NO_GAME[1]) out.push(`the focus is on "${at.focus.slice(0, 40)}"`);
    return out.map(wrong => `Show me how: ${wrong}`);
}

/* in the page: each side of the switch, the steps under it and where the focus is */
const measureSwitch = () => {
    const layersFrom = el => {
        const layers = [];
        for (let at = el; at; at = at.parentElement)
            layers.push(window.getComputedStyle(at).backgroundColor);
        return layers;
    };
    return [...document.querySelectorAll('.choice-rows-switch label')].map(label => {
        const style = window.getComputedStyle(label);
        const input = label.querySelector('input');
        return {
            name: label.textContent,
            chosen: input.checked,
            focused: document.activeElement === input,
            steps: document.querySelector('.no-game-q-body').innerText,
            fill: layersFrom(label),
            ink: window.getComputedStyle(label.querySelector('.choice-row-name')).color,
            ring: {
                outlineStyle: style.outlineStyle,
                outlineWidth: style.outlineWidth,
                outlineColor: style.outlineColor,
                boxShadow: style.boxShadow,
            },
        };
    });
};

/** SHELL-76: the lit side is the one whose steps are shown, by eye and by keys, and the focus shows on it. */
async function checkSwitch(page, scene, shot) {
    await page.evaluate(name => window.mountScene(name), scene);
    await page.getByRole('button', { name: NO_GAME[1], exact: true }).click();
    const out = [];
    const judgeSides = async (after, want) => {
        const sides = await page.evaluate(measureSwitch);
        const lit = sides.filter(side => side.chosen);
        if (sides.map(side => side.name).join() !== 'Windows,Linux' || lit.length !== 1)
            return out.push(
                `${after}: the sides are ${JSON.stringify(sides.map(side => side.name))}`,
            );
        const [fill, other] = [lit[0], sides.find(side => !side.chosen)].map(side =>
            effectiveBackground(side.fill),
        );
        if (lit[0].name !== want) out.push(`${after}: ${lit[0].name} is lit, not ${want}`);
        const words = want === 'Windows' ? 'Nothing to set up' : 'From Steam';
        if (!lit[0].steps.includes(words)) out.push(`${after}: the steps don't say "${words}"`);
        if (contrast(fill, other) < RING_MIN_CONTRAST)
            out.push(
                `${after}: the lit side is ${contrast(fill, other).toFixed(1)}:1 from the other`,
            );
        for (const side of sides) {
            const ratio = contrast(side.ink, effectiveBackground(side.fill));
            if (ratio < TEXT_MIN_CONTRAST)
                out.push(`${after}: "${side.name}" is ${ratio.toFixed(1)}:1 on its side`);
        }
        return lit[0];
    };
    await judgeSides('opened', 'Linux');
    const at = name => page.getByRole('radio', { name });
    await at('Linux').focus();
    for (const [key, want] of [
        ['ArrowLeft', 'Windows'],
        ['ArrowRight', 'Linux'],
    ]) {
        await page.keyboard.press(key);
        const lit = await judgeSides(key, want);
        if (lit.focused !== true) out.push(`${key}: the focus isn't on the lit side`);
        const fill = effectiveBackground(lit.fill);
        if (!ringColours(lit.ring).some(colour => contrast(colour, fill) >= RING_MIN_CONTRAST))
            out.push(`${key}: no focus ring to see on the lit side`);
    }
    if (shot) await page.screenshot({ path: shot });
    /* up and down go on to the page, from either side: the browser's own answer would flip it */
    for (const side of ['Linux', 'Windows'])
        for (const key of ['ArrowUp', 'ArrowDown']) {
            await at(side).check();
            await at(side).focus();
            await page.keyboard.press(key);
            await judgeSides(`${key} on ${side}`, side);
        }
    await at('Linux').check();
    /* the focus brought to the other side, as a controller's arrows bring it, and pressed */
    await at('Windows').evaluate(input => input.focus());
    await page.keyboard.press('Enter');
    await judgeSides('Enter', 'Windows');
    return out.map(wrong => `the switch, ${scene}: ${wrong}`);
}

/* the page scrolls inside its own box, so a picture of the whole of it needs a taller window */
async function picture(page, file) {
    if (!file) return;
    const { width, height } = page.viewportSize();
    await page.setViewportSize({ width, height: Math.max(height, PICTURE_PX) });
    await page.screenshot({ path: file });
    await page.setViewportSize({ width, height });
}

/** Opens each question of a scene in turn: what is wrong, by question. */
async function checkScene(page, scene, questions, { shotAt = () => null, says = {} }) {
    const out = [];
    await page.evaluate(name => window.mountScene(name), scene);
    if (!(await typefaceLoaded(page))) out.push(`${FONT} was not loaded`);
    await page.waitForTimeout(100);
    await picture(page, shotAt(`${scene}-0`));
    out.push(...judge(await page.evaluate(measure), []).map(w => `all closed: ${w}`));
    for (const [i, question] of questions.entries()) {
        await page.getByRole('button', { name: question, exact: true }).click();
        await picture(page, shotAt(`${scene}-${i + 1}`));
        const wrong = judge(await page.evaluate(measure), [question]);
        out.push(...wrong.map(w => `${question}: ${w}`));
        const words = says[question];
        if (words && !(await page.getByText(words).isVisible()))
            out.push(`${question}: "${words}" isn't said`);
    }
    return out;
}

async function main() {
    const made = {
        sheet: builtStylesheet(ASSETS, SRC_CSS) + (arg('--and-css') ?? ''),
        live: await bundleScene(ENTRY, 'help.tsx'),
    };
    const out = arg('--out');
    if (out) fs.mkdirSync(out, { recursive: true });
    const failures = [];
    const engines = await inEachEngine(async (browser, engine) => {
        for (const win of WINDOWS) {
            const at = `${engine}-${win.width}`;
            const shotAt = name => out && path.join(out, `help-built-${at}-${name}.png`);
            const page = await openScene(browser, win, {
                ...made,
                api: { '/api/network': network('other') },
            });
            const help = await openScene(browser, win, {
                ...made,
                api: { '/api/network': SHARING, '/api/updates': { updater: false } },
            });
            const wrong = [
                ...(await checkScene(page, 'no-game', NO_GAME, { shotAt })),
                ...(await checkConnect(page)),
                ...(await checkShowMeHow(page, shotAt('show-me-how'))),
                ...(await checkSwitch(page, 'no-game', shotAt('switch'))),
                ...(await checkScene(help, 'help', HELP, { shotAt })),
                ...(await checkSwitch(help, 'help', shotAt('help-switch'))),
            ];
            failures.push(...wrong.map(w => `${at}: ${w}`));
            /* a Windows PC's own lines */
            const windows = await openScene(browser, win, {
                ...made,
                api: {
                    '/api/network': { ...SHARING, pcOs: 'windows', windowsGames: true },
                    '/api/updates': { updater: false },
                },
            });
            for (const [scene, questions] of Object.entries({ 'no-game': NO_GAME, help: HELP })) {
                const theirs = await checkScene(windows, scene, questions, { says: ON_WINDOWS });
                failures.push(...theirs.map(w => `${at}, a Windows PC: ${w}`));
            }
            await windows.close();
            await page.close();
            await help.close();
        }
    });
    if (failures.length > 0) {
        console.error(`ui-check-help: ${failures.length} failures\n  ${failures.join('\n  ')}`);
        process.exit(1);
    }
    console.log(`ui-check-help: ${WINDOWS.length} widths measured in ${engines.join(' and ')}`);
}

await main();
