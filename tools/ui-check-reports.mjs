/* Offline check of Settings → About → Report a problem (docs/specs/reports.md; ui-check-specs.mjs
 * runs it). `expect(game, ok, message)` records a failure. */

import { openSettingsPage } from './ui-check-nav.mjs';
import { oneAtATime } from './demo-parts.mjs';

/* the demo's parts share one WebKit, whose pages share one clipboard: from a copy to its paste, no
 * other part may copy (DEMO-72) */
const withClipboard = oneAtATime();

const MIN_TOUCH_PX = 44;
const MIN_TEXT_PX = 120;

const OPEN_TRIES = 4;

/** Settings → About → Report a problem, open. A tap that lands while the page is still settling
 * (the list of problems arriving, a pop-up of the game's own) can be taken away with the block it
 * opened, so the button is pressed again, a few times, until the sheet is there. */
export async function openReportDialog(page) {
    const sheet = page.getByRole('dialog', { name: 'Report a problem' });
    for (let attempt = 1; attempt <= OPEN_TRIES; attempt += 1) {
        const about = await openSettingsPage(page, 'report');
        const open = about.getByRole('button', { name: 'Report a problem' });
        await open.scrollIntoViewIfNeeded();
        await open.click();
        const shown = await sheet
            .waitFor({ timeout: 5000 })
            .then(() => true)
            .catch(() => false);
        if (shown) return sheet;
    }
    await sheet.waitFor({ timeout: 5000 });
    return sheet;
}

/** REPORTS-01: the sheet shows the whole report, its buttons are touch-sized, and opening it sends nothing. */
export async function checkReportSheet(page, game, expect) {
    const posts = [];
    const onRequest = req => {
        if (req.method() === 'POST' && req.url().includes('/api/problems/reported'))
            posts.push(req.url());
    };
    page.on('request', onRequest);
    const sheet = await openReportDialog(page);
    const s = await sheet.evaluate(el => {
        const text = el.querySelector('textarea.problem-text');
        const height = n => n.getBoundingClientRect().height;
        return {
            textHeight: text ? height(text) : 0,
            readOnly: text?.readOnly ?? false,
            holdsReport: text?.value.includes('**GameSlate**') ?? false,
            actions: [...el.querySelectorAll('.qr-actions-row .tool-btn')].map(b => ({
                label: b.textContent?.trim() ?? '',
                height: height(b),
            })),
        };
    });
    expect(
        game,
        s.readOnly && s.holdsReport,
        "the sheet doesn't show the report's text, read-only",
    );
    expect(game, s.textHeight >= MIN_TEXT_PX, `the report's text is ${s.textHeight}px tall`);
    expect(
        game,
        s.actions.some(a => a.label.startsWith('Open on GitHub') || a.label === 'Copy'),
        'no Open or Copy',
    );
    for (const a of s.actions)
        expect(
            game,
            a.height >= MIN_TOUCH_PX,
            `"${a.label}" is ${a.height}px tall, under a touch's ${MIN_TOUCH_PX}`,
        );
    await page.keyboard.press('Escape');
    expect(game, (await sheet.count()) === 0, "Escape doesn't close the report");
    expect(game, posts.length === 0, 'opening and closing the report marked records as sent');
    page.off('request', onRequest);
}

/* The tester's two pages: a browser on the PC itself (localhost, a secure context, so the
 * clipboard API), and a phone on the home network over plain http (no clipboard API: the
 * selection and the browser's copy command). The phone's page is made from the demo's localhost
 * one by taking away what plain http doesn't have, before the app loads; the copy command it
 * falls back to is the browser's own. The real clipboard API is kept aside unused. */
const COPY_CASES = [
    { name: "the PC's own browser", plainHttp: false },
    { name: 'a phone over plain http', plainHttp: true },
];

function pageAs({ plainHttp }) {
    window.__copyCommands = 0;
    const exec = document.execCommand.bind(document);
    document.execCommand = (command, ...rest) => {
        if (command === 'copy') window.__copyCommands += 1;
        return exec(command, ...rest);
    };
    if (plainHttp) {
        Object.defineProperty(window, 'isSecureContext', { value: false });
        Object.defineProperty(window.Navigator.prototype, 'clipboard', { get: () => undefined });
    }
}

/* a note longer than one Discord message (2,000 characters), unique to the run and the case, so
 * a clipboard left over from another case or run can't match */
function longNote(caseName) {
    const tag = `${caseName} ${Date.now()}`;
    return `${tag} ${'The map froze in the Clock Tower. '.repeat(60)}`.slice(0, 2000);
}

/** What the clipboard holds, read by pasting into a box of the check's own (WebKit refuses a
 * script reading it). */
async function pasted(page) {
    await page.evaluate(() => {
        const box = document.createElement('textarea');
        box.id = 'report-check-paste';
        document.body.append(box);
        box.focus();
    });
    await page.keyboard.press('ControlOrMeta+V');
    const text = await page.locator('#report-check-paste').inputValue();
    await page.evaluate(() => document.getElementById('report-check-paste')?.remove());
    return text;
}

/** REPORTS-04, REPORTS-27: Copy puts the whole report on the clipboard, byte for byte, on the
 * PC's own browser and on a phone over plain http, then says to paste it in a message. */
export async function checkReportCopies({ browser, engine, game, url, expect }) {
    for (const c of COPY_CASES)
        await withClipboard(() => checkReportCopy(browser, { engine, game, url, expect, c }));
}

async function checkReportCopy(browser, { engine, game, url, expect, c }) {
    const at = `${engine}, ${c.name}:`;
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
    try {
        /* desktop Chrome lets a tap write the clipboard; headless Chromium asks for the grant
         * (WebKit has none to give, and lets it) */
        if (ctx.browser()?.browserType().name() === 'chromium')
            await ctx.grantPermissions(['clipboard-write']);
        await ctx.addInitScript(pageAs, { plainHttp: c.plainHttp });
        const page = await ctx.newPage();
        await page.goto(url);
        await page.waitForSelector('[data-panel-tab]');
        const secure = await page.evaluate(
            () => window.isSecureContext && window.navigator.clipboard !== undefined,
        );
        expect(game, secure === !c.plainHttp, `${at} the page's secure context is ${secure}`);
        const sheet = await openReportDialog(page);
        await sheet.locator('.problem-note textarea').fill(longNote(c.name));
        const shown = await sheet.locator('textarea.problem-text').inputValue();
        await sheet.getByRole('button', { name: 'Copy' }).click();
        const said = sheet.locator('.problem-help[role="status"]');
        await said.waitFor();
        /* REPORTS-27 */
        expect(
            game,
            (await said.textContent())?.startsWith('Copied. Paste it in a message') === true,
            `${at} after Copy the sheet says "${await said.textContent()}"`,
        );
        const commands = await page.evaluate(() => window.__copyCommands);
        expect(
            game,
            c.plainHttp ? commands > 0 : commands === 0,
            `${at} the copy command ran ${commands} times`,
        );
        await page.keyboard.press('Escape');
        const clipboard = await pasted(page);
        /* REPORTS-04 */
        expect(
            game,
            shown.length > 2000 && clipboard === shown,
            `${at} the clipboard holds ${clipboard.length} characters, not the ${shown.length} shown`,
        );
    } finally {
        await ctx.close();
    }
}

/* A plugin's problem, and its words: a canary, then a word longer than any phone is wide */
const WORDS_CANARY = 'CANARY-5e8a-SteamTicket';
/* plain objects: the sdk's problems.ts imports siblings Node can't load from source here; a
 * stub the page's schema refuses fails the check as a missing line */
const PLUGIN_PROBLEMS = {
    coreVersion: 'dev',
    os: 'linux x64',
    problems: [
        {
            id: 3,
            status: 'new',
            record: {
                source: 'plugin',
                plugin: { id: 'demo', version: '1.0.0', sdkApi: 5 },
                problem: { kind: 'threw', gameId: 'demo-game', line: 12 },
            },
        },
    ],
};
const PLUGIN_WORDS = {
    messages: [{ id: 3, text: `${WORDS_CANARY} ${'x'.repeat(250)}` }],
};

/** REPORTS-26: on the PC's own page (the demo's localhost), a plugin's words show under its
 * problem, inside About's plate at a phone's width, and Copy puts the report without them on the
 * clipboard. The PC's answers are stubbed: the demo's plugins don't fail. */
export const checkPluginWords = opts => withClipboard(() => pluginWords(opts));

async function pluginWords({ browser, engine, game, url, expect }) {
    const at = `${engine}, a plugin's own words:`;
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 } });
    try {
        if (ctx.browser()?.browserType().name() === 'chromium')
            await ctx.grantPermissions(['clipboard-write']);
        const page = await ctx.newPage();
        const json = body => route =>
            route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
        await page.route('**/api/problems', json(PLUGIN_PROBLEMS));
        await page.route('**/api/problems/messages', json(PLUGIN_WORDS));
        await page.goto(url);
        await page.waitForSelector('[data-panel-tab]');
        const about = await openSettingsPage(page, 'report');
        const said = about.locator('.problem-said');
        await said.waitFor().catch(() => {});
        const shown = await said.textContent().catch(() => null);
        expect(
            game,
            shown === `The plugin said: “${PLUGIN_WORDS.messages[0].text}”`,
            `${at} the row says ${JSON.stringify(shown)}`,
        );
        const box = await about.evaluate(el => {
            const plate = el.querySelector('.about-text')?.getBoundingClientRect();
            /* the words' own box: an inline box spans the text it holds, where the block line's
             * box keeps its width while the text runs out of it */
            const line = el.querySelector('.problem-said bdi')?.getBoundingClientRect();
            return {
                inside: plate && line ? line.right <= plate.right + 0.5 : false,
                pageScrolls: document.documentElement.scrollWidth > window.innerWidth,
            };
        });
        expect(
            game,
            box.inside && !box.pageScrolls,
            `${at} the words run past About's plate or widen the page`,
        );
        await about.getByRole('button', { name: 'Report a problem' }).click();
        const sheet = page.getByRole('dialog', { name: 'Report a problem' });
        const report = await sheet.locator('textarea.problem-text').inputValue();
        await sheet.getByRole('button', { name: 'Copy' }).click();
        await sheet.locator('.problem-help[role="status"]').waitFor();
        await page.keyboard.press('Escape');
        const clipboard = await pasted(page);
        expect(
            game,
            report.includes('live.js line 12') &&
                clipboard === report &&
                !clipboard.includes('CANARY'),
            `${at} the copied report holds the plugin's words, or isn't the report`,
        );
    } finally {
        await ctx.close();
    }
}
