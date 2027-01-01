/*
 * SETTINGS-835 to 842 in the browser: Settings → Chat AI set up from nothing to a chat, on a 360 px
 * phone and a 390 px one in Chromium and on an iPad in WebKit, with a made-up key and a Gemini that
 * is answered here (no demo calls out). It turns every question to one model away with
 * a 503, so the busy card shows in both. At every stage: nothing scrolls sideways, and every row,
 * button and link is a fingertip tall. The pictures of the stages go to the run's folder.
 */

import path from 'node:path';
import { closeRouted } from './close-routed.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

const SCREENS = [
    { name: 'phone-360', engine: 'chromium', width: 360, height: 780 },
    { name: 'phone-390', engine: 'chromium', width: 390, height: 844 },
    { name: 'ipad', engine: 'webkit', width: 820, height: 1180 },
];
const TOUCH_PX = 44;
const PICTURE_PX = 1180;
const STEP_MS = 10_000;
const KEY = 'AIza-ui-demo-made-up';
const FLASH = 'gemini-3.8-flash';
const LITE = 'gemini-3.5-flash-lite';
/* about as many as Gemini lists: a long list must stay in its box */
const MODELS = [
    FLASH,
    LITE,
    ...Array.from({ length: 40 }, (_, i) => `gemini-made-up-${String(i).padStart(2, '0')}`),
];
const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*',
};
const LIST_DOWN = 'The list is down for now.';
const ANSWER = 'The demo provider answered.';

/** Gemini, answered here; the models asked, in order. A chat with FLASH is turned away, and so is
 * the list while `listDown`. */
async function fakeGemini(ctx) {
    const gemini = { asked: [], listDown: false };
    const { asked } = gemini;
    await ctx.route('https://generativelanguage.googleapis.com/**', async route => {
        const req = route.request();
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
        if (req.method() === 'GET' && gemini.listDown)
            return route.fulfill({
                status: 500,
                headers: CORS,
                json: { error: { message: LIST_DOWN } },
            });
        if (req.method() === 'GET')
            return route.fulfill({
                headers: CORS,
                json: { data: MODELS.map(id => ({ id: `models/${id}` })) },
            });
        const { model } = req.postDataJSON();
        asked.push(model);
        if (model === FLASH)
            return route.fulfill({
                status: 503,
                headers: CORS,
                json: { error: { message: 'The model is overloaded.' } },
            });
        const text = JSON.stringify({ choices: [{ delta: { content: ANSWER } }] });
        return route.fulfill({
            headers: { ...CORS, 'content-type': 'text/event-stream' },
            body: `data: ${text}\n\ndata: [DONE]\n\n`,
        });
    });
    return gemini;
}

/** Run in the page: what is too short for a finger, and how far the page runs sideways. */
function measure(minPx) {
    const root = document.querySelector('.ai-section') ?? document.querySelector('.chat-feed');
    const sideways = [document.scrollingElement, ...root.querySelectorAll('*')]
        .filter(el => el.scrollWidth > el.clientWidth + 1)
        .filter(el => el === document.scrollingElement || el.clientWidth > 1)
        .filter(el => window.getComputedStyle(el).overflowX !== 'visible')
        .map(el => el.className || el.tagName);
    const edge = document.documentElement.clientWidth;
    const targets = root.querySelectorAll('.choice-row, .ai-steps button, .ai-busy button, a');
    const boxes = [...targets].map(el => ({
        name: el.textContent.trim().slice(0, 40),
        r: el.getBoundingClientRect(),
    }));
    return {
        sideways,
        cut: boxes.filter(b => b.r.left < 0 || b.r.right > edge + 0.5).map(b => b.name),
        short: boxes.filter(b => b.r.height < minPx - 0.5).map(b => `${b.name} ${b.r.height}px`),
    };
}

const STEPS = '.ai-section .ai-step';
const openSteps = page => page.locator(`${STEPS}.is-open h3`).allInnerTexts();
const finishedSteps = page => page.locator(`${STEPS}.is-done .ai-step-value`).allInnerTexts();

/** What `read` gives once it says `want`, or what it last gave when the page never got there in
 * STEP_MS. The page settles its steps a render after the models arrive (useSteps closes the key's step
 * in an effect), so a read taken the moment a button shows can be one render early: wait for what the
 * page shows, never for a time. */
async function showing(page, read, want) {
    const end = Date.now() + STEP_MS;
    let got = await read();
    while (JSON.stringify(got) !== JSON.stringify(want) && Date.now() < end) {
        await page.waitForTimeout(100);
        got = await read();
    }
    return got;
}
const button = (page, name) => page.getByRole('button', { name, exact: true });

/**
 * SETTINGS-838: a browser clicks what has the focus once a key's press is over, so an Enter that
 * closes a step must not also press the Start chatting it leaves the focus on. Only a real press
 * shows it.
 */
async function enterStays(page, say) {
    const closedBy = async what => {
        await page.keyboard.press('Enter');
        /* longer than the click takes to come, and than a second press is held back (300 ms) */
        await page.waitForTimeout(400);
        const left = await page.evaluate(() => ({
            chat: document.querySelector('.composer-input') !== null,
            focus: document.activeElement?.className ?? '',
            open: document.querySelectorAll('.ai-section .ai-step.is-open').length,
        }));
        say(!left.chat, `Enter ${what} also pressed Start chatting`);
        say(
            left.open === 0 && left.focus.includes('ai-start'),
            `Enter ${what} left ${left.open} steps open and the focus on "${left.focus}"`,
        );
    };
    await button(page, 'Change Daily limit').click();
    await page.locator('input[value="fifty"]').focus();
    await page.keyboard.press('ArrowDown');
    await closedBy('on a limit');
    await button(page, 'Change Daily limit').click();
    await page.locator('.choice-row', { hasText: 'Set my own limit' }).click();
    await page.getByLabel('Daily limit (tokens)').fill('155000');
    await closedBy('in the limit field');
}

/**
 * SETTINGS-842: a key typed by hand whose check fails halfway keeps its step and the focus, so the
 * rest of it lands in its own field and never in the model's, in clear.
 */
async function halfTyped(page, gemini, { say, stage }) {
    const field = page.locator('.ai-steps input[type="password"]');
    gemini.listDown = true;
    await field.focus();
    await page.keyboard.type(KEY.slice(0, 9));
    await page.getByText(LIST_DOWN).waitFor({ timeout: STEP_MS });
    await page.keyboard.type(KEY.slice(9));
    say((await field.inputValue()) === KEY, 'the rest of a half-typed key left its field');
    await page.getByText(LIST_DOWN).waitFor({ timeout: STEP_MS });
    const shown = await page.locator('.ai-section input:not([type="password"])').count();
    const rows = await page.locator('.ai-section input[type="radio"]').count();
    say(shown === rows, 'a text field opened while the key was typed');
    await stage('key-not-checked');
    gemini.listDown = false;
    await button(page, 'Check again').click();
}

async function walk(page, gemini, { say, stage }) {
    const { asked } = gemini;
    const same = (what, got, want) =>
        say(
            JSON.stringify(got) === JSON.stringify(want),
            `${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`,
        );
    /* nothing set (SETTINGS-837) */
    await openSettingsPage(page, 'ai');
    await page.locator('.choice-row', { hasText: 'Google Gemini' }).click();
    same('open with nothing set', await openSteps(page), [
        'Which AI do you use?',
        'Paste your key',
    ]);
    await stage('1-nothing-set');

    /* the key typed: checked by itself (SETTINGS-842, 835, 836) */
    await halfTyped(page, gemini, { say, stage });
    await page.getByText('Show all models').waitFor({ timeout: STEP_MS });
    const withKey = ['Google Gemini', 'Key works'];
    same('finished with a key', await showing(page, () => finishedSteps(page), withKey), withKey);
    const openWithKey = ['Model', 'Most it may use in a day'];
    same('open with a key', await showing(page, () => openSteps(page), openWithKey), openWithKey);
    say(await button(page, 'Start chatting').isDisabled(), 'Start chatting is lit with no limit');
    same('spent on checking the key', asked, []);
    say(!(await page.content()).includes(KEY), 'the key is in the page');
    await stage('2-key-works');

    await button(page, 'Show all models').click();
    const rows = page.locator('.ai-all-models .choice-row');
    same('rows in all models', await rows.count(), MODELS.length);
    await stage('3-all-models');
    await page.getByLabel('Find a model').fill('3.8');
    same('rows for "3.8"', await rows.count(), 1);
    await rows.first().click();

    await page.locator('.choice-row', { hasText: 'About 50 questions' }).click();
    const allDone = ['Google Gemini', 'Key works', 'Gemini 3.8 Flash', 'About 50 questions'];
    same('finished', await showing(page, () => finishedSteps(page), allDone), allDone);
    say(await button(page, 'Start chatting').isEnabled(), 'Start chatting stays dim when finished');
    await stage('4-all-done');
    await enterStays(page, say);

    /* busy in Chat, then in Settings (SETTINGS-840, 841) */
    await button(page, 'Start chatting').click();
    await page.locator('.composer-input').fill('Where do I go next?');
    await page.locator('.composer-input').press('Enter');
    await button(page, 'Use 3.5 Flash-Lite for now').waitFor({ timeout: STEP_MS });
    await stage('5-busy-in-chat');
    await button(page, 'Use 3.5 Flash-Lite for now').click();
    await page.getByText(ANSWER).waitFor({ timeout: STEP_MS });
    same('models asked', asked, [FLASH, LITE]);
    say((await page.locator('.ai-busy').count()) === 0, 'the busy card stays after an answer');
    await openSettingsPage(page, 'ai');
    await button(page, 'Change Model').click();
    await page.locator('.choice-row', { hasText: 'Gemini 3.8 Flash' }).click();
    await button(page, 'Ask it a test question').click();
    await page.locator('.ai-busy').waitFor({ timeout: STEP_MS });
    /* SETTINGS-11: Chat's question to the busy model was turned away, so it used nothing */
    const uncounted = await page.getByText('without a token count').count();
    say(uncounted === 0, 'a question turned away is called a reply without a count');
    await stage('6-busy');
}

export async function checkAiSetup(engines, { url, expect, outDir }) {
    for (const screen of SCREENS) {
        const ctx = await engines[screen.engine].newContext({
            viewport: { width: screen.width, height: screen.height },
            deviceScaleFactor: 2,
        });
        const say = (ok, msg) => expect(`Chat AI's setup, ${screen.name}`, ok, msg);
        try {
            const gemini = await fakeGemini(ctx);
            const page = await ctx.newPage();
            await page.goto(url);
            await page.waitForSelector('[data-panel-tab]');
            const stage = async name => {
                /* the focus moves on when a step closes: let the page settle under it */
                await page.waitForTimeout(200);
                const m = await page.evaluate(measure, TOUCH_PX);
                say(m.sideways.length === 0, `${name} scrolls sideways: ${m.sideways.join(', ')}`);
                say(m.cut.length === 0, `${name} runs off the screen: ${m.cut.join(', ')}`);
                say(m.short.length === 0, `${name} is short of a finger: ${m.short.join(', ')}`);
                /* the picture is of the whole setup, which is taller than a phone */
                const { width, height } = screen;
                await page.setViewportSize({ width, height: Math.max(height, PICTURE_PX) });
                const file = path.join(outDir, `ai-setup-${screen.name}-${name}.png`);
                await page.screenshot({ path: file });
                await page.setViewportSize({ width, height });
            };
            await walk(page, gemini, { say, stage });
        } catch (err) {
            /* Recovered: a stage never reached is this check's failure, and the others still run */
            say(false, `stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
        } finally {
            await closeRouted(ctx);
        }
    }
}
