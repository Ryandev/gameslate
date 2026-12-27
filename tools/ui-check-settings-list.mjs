#!/usr/bin/env node
/*
 * Offline check, in the real built CSS and a real browser, at a phone (390 x 844) and an iPad
 * (820 x 1180), of Settings' home list (docs/specs/settings.md, SETTINGS-167 to 172): the header
 * card (what is playing, devices connected, the one lead action), the "Needs you" block, the rows
 * in their groups with an icon, a label and a live value each, and the Danger zone. The real
 * SettingsPage is drawn with made-up props: Ocarina of Time playing, two devices connected, one
 * plugin update waiting. Pictures go to --out (default: the system temp folder), named
 * s546-list-<phone|ipad>-<label>.png (`--label before|after`); `--before` takes pictures and
 * asserts nothing. No baseline is read or written. Run `yarn build:web` first.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { builtStylesheet } from './ui-check-built-css.mjs';
import { contrast } from './css-colour.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'packages/web/dist/assets');
const SRC_SHELL_CSS = path.join(ROOT, 'packages/web/src/panels/settings-shell.css');
const arg = name => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
};
const OUT = arg('--out') ?? os.tmpdir();
const LABEL = arg('--label') ?? 'after';
const ONLY_PICTURES = process.argv.includes('--before');
const WINDOWS = [
    { name: 'phone', width: 390, height: 844 },
    { name: 'ipad', width: 820, height: 1180 },
];
const BRAND_RED = 'rgb(200, 62, 43)';
const TAP_PX = 44;
const COLUMN_PX = 560;
const TEXT_CONTRAST = 4.5;

const ENTRY = `
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SettingsPage } from './packages/web/src/panels/SettingsPage.tsx';
import { TopBar } from './packages/web/src/panels/ShellChrome.tsx';
import { useNeeds } from './packages/web/src/hooks/useNeeds.ts';
import { needsOf } from './packages/web/src/settings/settings-needs.ts';

const noop = () => undefined;
const everything = base => new Proxy(base, { get: (t, k) => (k in t ? t[k] : noop) });
const plugin = (id, name, update) => ({
    id, name, version: '1.0.0', untested: false, updateNotices: [], notices: false, author: null,
    installed: { url: 'https://example.test/' + id, updates: true, autoUpdate: false, previous: null,
        update, checkError: null, index: null },
});
const waiting = { version: '1.1.0', sha256: 'a'.repeat(64), wants: ['read'], automatic: false, waitingForGame: false };
const make = over => ({
    titleStrip: null, connStatus: 'live', isGameRunning: true, gameId: 'oot', gameTitle: 'Ocarina of Time',
    connectedClients: 2, stayAwakeOn: true, onToggleStayAwake: noop,
    llmSettings: { kind: 'anthropic', apiKey: '', tokensPerDay: 0 }, onChangeLlmSettings: noop,
    aiUsage: { day: '', tokens: 0 }, chatOptions: { hintTier: 1, drawMapTrails: false },
    onChangeChatOptions: noop,
    plugins: everything({ data: { plugins: [plugin('a', 'Example Quest', waiting), plugin('b', 'Other', null)], known: [], reading: [] }, error: null }),
    pairing: everything({ view: { asker: 'pc', hasMain: true, devices: [], pending: [] }, error: null, code: null }),
    spoilers: { gameTitle: 'Ocarina of Time', level: 'left', revealed: 0, onLevel: noop, onHideRevealed: noop },
    ...over,
});
/* the shell's bar over the page, its cog counting what the list holds (SETTINGS-200 to 202) */
function Screen({ props }) {
    const count = useNeeds(needsOf(props.plugins.data?.plugins)).items.length;
    return (
        <>
            <TopBar enabledPanels={[]} current="settings" tabsDisabled={false} onSelect={noop}
                onOpenSettings={noop} needsCount={count} logo={null} tabIconSrc={() => null}
                titles={{}} guides={[]} onAddGuide={noop} />
            <SettingsPage {...props} />
        </>
    );
}
window.mountList = (quiet, longName) => {
    localStorage.clear();
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.style.cssText = 'min-height:100vh;display:flex;flex-direction:column';
    document.body.append(host);
    const props = quiet
        ? make({ plugins: everything({ data: { plugins: [plugin('b', 'Other', null)], known: [], reading: [] }, error: null }) })
        : make(longName ? { gameTitle: 'The Legend of Zelda: Majora’s Mask, the Collector’s Edition, with every Extra Included' } : {});
    flushSync(() => createRoot(host).render(<Screen props={props} />));
};
`;

async function script() {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'settings-list.tsx',
        },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: {
            'process.env.NODE_ENV': '"production"',
            __GAMESLATE_VERSION__: '"check"',
            'import.meta.env.BASE_URL': '"/"',
        },
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    return out.outputFiles[0].text;
}

/** In the page: the list's blocks, rows and what they hold. */
const measure = () => {
    const css = (el, p) => window.getComputedStyle(el)[p];
    const box = el => {
        const r = el.getBoundingClientRect();
        return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            w: r.width,
            h: r.height,
        };
    };
    const behind = el => {
        for (let e = el; e; e = e.parentElement) {
            const c = css(e, 'backgroundColor');
            if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
        }
        return 'rgb(0, 0, 0)';
    };
    const text = el => ({
        what: el.textContent.trim().slice(0, 40),
        colour: css(el, 'color'),
        on: behind(el),
    });
    const head = document.querySelector('.settings-head');
    const lead = document.querySelector('.settings-lead');
    return {
        widest: Math.max(
            ...[...document.querySelector('.settings-page').children].map(c => box(c).w),
        ),
        head: head
            ? { ...box(head), text: head.textContent, bg: css(head, 'backgroundColor') }
            : null,
        lead: lead
            ? {
                  ...box(lead),
                  bg: css(lead, 'backgroundColor'),
                  colour: css(lead, 'color'),
                  text: lead.textContent.trim(),
                  tag: lead.tagName,
              }
            : null,
        needs: [...document.querySelectorAll('.settings-need')].map(n => ({
            ...box(n),
            text: n.textContent.trim().replace(/\s+/g, ' '),
            dismiss: (() => {
                const d = n.querySelector('.settings-need-dismiss');
                return d ? box(d) : null;
            })(),
        })),
        groups: [...document.querySelectorAll('.settings-group')].map(g => ({
            name: g.querySelector('.settings-group-title')?.textContent.trim() ?? '',
            danger: g.classList.contains('is-danger'),
            rows: [...g.querySelectorAll('.settings-row')].map(r => ({
                ...box(r),
                title: r.querySelector('.settings-row-title')?.textContent.trim() ?? '',
                value: r.querySelector('.settings-state')?.textContent.trim() ?? '',
                icon: r.querySelector('.settings-row-icon svg') !== null,
                dot: r.querySelector('.settings-dot') !== null,
                href: r.getAttribute('href'),
            })),
        })),
        texts: [
            ...document.querySelectorAll(
                '.settings-row-title, .settings-state, .settings-group-title, .settings-need-title, .settings-need-why, .settings-head',
            ),
        ].map(text),
    };
};

/** In the page: the shell's cog, its name and its number (SETTINGS-200, 201). */
const measureCog = () => {
    const c = document.querySelector('.fm-topbar-cog');
    if (!c) return null;
    const b = c.querySelector('.fm-cog-badge');
    const css = (el, p) => window.getComputedStyle(el)[p];
    const r = c.getBoundingClientRect();
    return {
        w: r.width,
        h: r.height,
        label: c.getAttribute('aria-label'),
        badge: b
            ? { text: b.textContent, colour: css(b, 'color'), bg: css(b, 'backgroundColor') }
            : null,
        /* the number's box and the gear's centre, to see the number leaves the gear's middle bare */
        badgeBox: b ? b.getBoundingClientRect().toJSON() : null,
        gearCentre: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
    };
};

/** The number leaves the middle of the gear bare (SETTINGS-201). */
function judgeNumberOffGear(at, cog, ok) {
    const box = cog?.badgeBox;
    const centre = cog?.gearCentre;
    ok(
        box &&
            centre &&
            !(
                centre.x >= box.left &&
                centre.x <= box.right &&
                centre.y >= box.top &&
                centre.y <= box.bottom
            ),
        `${at} SETTINGS-201 the cog's number covers the middle of the gear: ${JSON.stringify({ box, centre })}`,
    );
}

/** The cog with one update waiting: its number, name, lettering and size. */
function judgeCog(at, cog, ok) {
    ok(
        cog?.badge?.text === '1' && cog.label === 'Settings, 1 waiting on you',
        `${at} SETTINGS-200 the cog says: ${JSON.stringify(cog)}`,
    );
    if (cog?.badge) {
        const c = contrast(cog.badge.colour, cog.badge.bg);
        ok(c >= TEXT_CONTRAST, `${at} SETTINGS-201 the cog's number is ${c.toFixed(2)}:1`);
    }
    ok(
        cog !== null && cog.w >= TAP_PX - 0.5 && cog.h >= TAP_PX - 0.5,
        `${at} SETTINGS-201 the cog is ${cog?.w}x${cog?.h}px`,
    );
    judgeNumberOffGear(at, cog, ok);
}

/** Nothing waiting: no number. Then one waiting, dismissed on the list: the number goes at once. */
async function checkCogFollowsList(page, win, ok) {
    ok(
        (await page.evaluate(measureCog))?.badge === null,
        `${win.name}: SETTINGS-200 a number on the cog with nothing waiting`,
    );
    await page.evaluate(() => window.mountList(false));
    await page.click('.settings-need-dismiss');
    ok(
        (await page.evaluate(measureCog))?.badge === null,
        `${win.name}: SETTINGS-202 the cog keeps its number after a dismissal`,
    );
}

/** A game whose name takes two lines: the green dot stays a circle (SETTINGS-301). */
async function checkDotStaysRound(page, win, ok) {
    await page.evaluate(() => window.mountList(false, true));
    await page.waitForTimeout(100);
    const dot = await page.evaluate(() => {
        const d = document.querySelector('.settings-head-dot');
        const line = document.querySelector('.settings-head-line');
        if (!d || !line) return null;
        const r = d.getBoundingClientRect();
        return { w: r.width, h: r.height, lineH: line.getBoundingClientRect().height };
    });
    ok(dot !== null, `${win.name}: SETTINGS-301 no green dot beside a long game name`);
    if (dot === null) return;
    ok(
        dot.lineH > 1.6 * 21 * 1.2,
        `${win.name}: SETTINGS-301 the long name did not take two lines (${dot.lineH}px), so the check proves nothing`,
    );
    ok(
        Math.abs(dot.w - dot.h) < 0.5,
        `${win.name}: SETTINGS-301 the dot is ${dot.w}x${dot.h}px, not a circle`,
    );
}

function judgeHead(at, m, ok) {
    ok(m.head !== null, `${at} SETTINGS-167 no header card`);
    if (m.head) {
        ok(
            /Playing Ocarina of Time/.test(m.head.text),
            `${at} SETTINGS-167 the header says: ${m.head.text}`,
        );
        ok(
            /2 devices connected/.test(m.head.text),
            `${at} SETTINGS-167 no "2 devices connected": ${m.head.text}`,
        );
    }
    ok(
        m.lead !== null && /Add a phone or tablet/.test(m.lead.text),
        `${at} SETTINGS-167 no lead action`,
    );
    if (m.lead) {
        ok(
            m.lead.bg === BRAND_RED,
            `${at} SETTINGS-167 the lead action is ${m.lead.bg}, not the icon's red`,
        );
        ok(m.lead.h >= TAP_PX - 0.5, `${at} SETTINGS-166 the lead action is ${m.lead.h}px high`);
    }
}

function judge(win, m, ok) {
    const at = `${win.name}:`;
    judgeHead(at, m, ok);
    ok(
        m.needs.length === 1 && /Example Quest/.test(m.needs[0]?.text ?? ''),
        `${at} SETTINGS-168 needs-you items: ${JSON.stringify(m.needs.map(n => n.text))}`,
    );
    for (const n of m.needs)
        ok(
            n.dismiss !== null && n.dismiss.w >= TAP_PX - 0.5 && n.dismiss.h >= TAP_PX - 0.5,
            `${at} SETTINGS-168 a dismiss tap under ${TAP_PX}px`,
        );
    const names = m.groups.map(g => g.name);
    ok(
        JSON.stringify(names) === JSON.stringify(['This device', 'Your PC', 'Help', 'Danger zone']),
        `${at} SETTINGS-169 groups: ${JSON.stringify(names)}`,
    );
    for (const g of m.groups)
        for (const r of g.rows) {
            ok(r.icon, `${at} SETTINGS-169 "${r.title}" has no icon`);
            ok(r.h >= TAP_PX - 0.5, `${at} SETTINGS-166 "${r.title}" is ${r.h}px high`);
        }
    const plugins = m.groups.flatMap(g => g.rows).find(r => r.title === 'Plugins');
    ok(plugins?.dot === true, `${at} SETTINGS-168 the Plugins row has no amber dot`);
    ok(plugins?.value === '2', `${at} SETTINGS-170 the Plugins value is "${plugins?.value}"`);
    const danger = m.groups.find(g => g.name === 'Danger zone');
    ok(
        danger?.danger === true && danger.rows.some(r => r.title === 'Uninstall GameSlate'),
        `${at} SETTINGS-169 no Danger zone with Uninstall`,
    );
    ok(m.widest <= COLUMN_PX + 1, `${at} SETTINGS-156 a block is ${m.widest}px wide`);
    for (const t of m.texts)
        ok(
            contrast(t.colour, t.on) >= TEXT_CONTRAST,
            `${at} SETTINGS-166 "${t.what}" is ${contrast(t.colour, t.on).toFixed(2)}:1`,
        );
}

async function main() {
    const sheet = builtStylesheet(ASSETS, SRC_SHELL_CSS);
    const live = await script();
    const failures = [];
    const ok = (cond, msg) => cond || failures.push(msg);
    fs.mkdirSync(OUT, { recursive: true });
    let measured = 0;
    const browser = await chromium.launch();
    try {
        for (const win of WINDOWS) {
            const page = await browser.newPage({
                viewport: { width: win.width, height: win.height },
            });
            await page.route('http://settings.test/', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'text/html',
                    body: `<!doctype html><html><head><meta charset="utf-8"><style>${sheet}</style></head><body></body></html>`,
                }),
            );
            /* a PC with no updater: the Updates row is the tester's build only (UPDATES-08) */
            await page.route('http://settings.test/api/**', r =>
                r.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: '{"updater":false}',
                }),
            );
            await page.goto('http://settings.test/');
            await page.addScriptTag({ content: live });
            await page.evaluate(() => window.mountList(false));
            await page.waitForTimeout(150);
            const m = await page.evaluate(measure);
            const cog = await page.evaluate(measureCog);
            /* the page scrolls inside the window: size the window to it so the picture shows it all */
            const full = await page.evaluate(
                () => document.querySelector('.settings-page').scrollHeight,
            );
            await page.setViewportSize({ width: win.width, height: Math.max(win.height, full) });
            await page.screenshot({
                path: path.join(OUT, `s546-list-${win.name}-${LABEL}.png`),
                fullPage: true,
            });
            if (!ONLY_PICTURES) {
                judge(win, m, ok);
                judgeCog(`${win.name}:`, cog, ok);
                measured++;
                /* nothing waiting: no "Needs you" block at all, and no dot */
                await page.evaluate(() => window.mountList(true));
                await page.waitForTimeout(100);
                const q = await page.evaluate(measure);
                ok(
                    q.needs.length === 0,
                    `${win.name}: SETTINGS-168 an item shows with nothing waiting`,
                );
                ok(
                    await page.evaluate(() => !/Needs you/.test(document.body.textContent)),
                    `${win.name}: SETTINGS-168 "Needs you" is drawn with nothing waiting`,
                );
                ok(
                    q.groups.every(g => g.rows.every(r => !r.dot)),
                    `${win.name}: SETTINGS-168 a dot with nothing waiting`,
                );
                await checkCogFollowsList(page, win, ok);
                await checkDotStaysRound(page, win, ok);
                measured++;
            }
            await page.close();
        }
    } finally {
        await browser.close();
    }
    if (!ONLY_PICTURES && measured === 0) failures.push('nothing was measured');
    if (failures.length > 0) {
        console.error(
            `ui-check-settings-list: ${failures.length} failures\n  ${failures.join('\n  ')}`,
        );
        process.exit(1);
    }
    console.log(`ui-check-settings-list: ${measured} layouts measured at phone and iPad size`);
}

await main();
