/*
 * Offline check of the page a device that isn't paired is shown (docs/specs/only-paired.md), in
 * Chromium and WebKit, on a phone (at 200% too), a small phone, a tablet and a phone on its side:
 *   - PAIRING-135: it is in the middle of the screen, or scrolls from its top when it is taller,
 *     and never runs off sideways; so are "Connecting to your PC…", the plain-http page and the
 *     page after a reset
 *   - PAIRING-131: eight boxes and Pair under them, as wide as the help; digits typed and pasted by
 *     key show in the boxes; one box is marked while the field has the focus, and nothing
 *     of the field itself shows; only a whole code lights Pair, Enter sends it, and a refusal is said
 *     directly under the boxes with the digits still there
 *   - PAIRING-134: the help's answers are closed at first; each is opened by key in turn, which
 *     closes the last, and "Settings→Share", "Add a device" and the address stay whole
 * `ui-check-unpaired-layout.mjs` judges the numbers. The page is the demo's own at a made-up
 * .local name (so no offer to move to one), and its pairing routes are answered here.
 * Screenshots land in `.harness/demo-unpaired-*.png`.
 */

import path from 'node:path';
import { closeRouted } from './close-routed.mjs';
import { withClipboard } from './demo-parts.mjs';
import { serveAtHost } from './ui-check-host-switch.mjs';
import {
    MIN_TOUCH_PX,
    judgeCard,
    judgeForm,
    judgePhrases,
    measureCard,
    measureForm,
    measurePhrases,
} from './ui-check-unpaired-layout.mjs';

const HOST = 'mabel-check.local';
const SIZES = [
    { name: 'phone', width: 390, height: 780 },
    { name: 'small-phone', width: 360, height: 640 },
    { name: 'tablet', width: 1024, height: 768 },
    { name: 'phone-sideways', width: 844, height: 390 },
    /* the phone's page at 200% */
    { name: 'phone-zoomed', width: 195, height: 390 },
];
const UNPAIRED = { asker: 'unpaired', hasMain: true };
/* any words do: the page shows the PC's own, or its line for a wrong code */
const REFUSAL = "That code didn't work. Check the eight digits, or get a new code on the PC.";
const RESET = { asker: 'unpaired', hasMain: false };
/* far narrower than any phone, so a phrase that may break does, whatever the sentence round it: at
 * the real widths each happens to fit its line (seen with the rule taken out). One that no longer
 * fits a line of its own may break. */
const NARROWEST_CARD_PX = 120;

const answersOf = port => [
    { question: 'How do I pair?', phrases: ['Settings→Share', 'Add a device'] },
    { question: 'Why am I seeing this?', phrases: [] },
    { question: 'How do I stop seeing it?', phrases: [`http://localhost:${port}`] },
];

export async function checkUnpairedPage(engines, { port, expect, outDir }) {
    for (const [engine, browser] of Object.entries(engines))
        for (const size of SIZES) {
            const label = what => `unpaired page, ${engine}, ${size.name}: ${what}`;
            const shot = (page, what) =>
                page.screenshot({
                    path: path.join(outDir, `demo-unpaired-${engine}-${size.name}-${what}.png`),
                });
            for (const check of [checkForm, checkHelp, checkPlainHttp, checkReset, checkWaiting])
                await check({ browser, size, port, label, shot, expect, sent: [] }).catch(err =>
                    expect(label(check.name), false, err.message),
                );
        }
}

const unpaired = route => route.fulfill({ json: UNPAIRED });

/* Opens the page as `pairing` answers it, hands it to `look`, and closes it. */
async function onPage(at, look, { scheme = 'https', pairing = unpaired } = {}) {
    const { browser, size, port, sent } = at;
    const ctx = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 2,
    });
    try {
        await serveAtHost(ctx, { host: HOST, port, pairing, httpsName: null });
        await ctx.route('**/api/pairing/pair', route => {
            sent.push(route.request().postDataJSON().code);
            return route.fulfill({ status: 403, json: { error: REFUSAL } });
        });
        const page = await ctx.newPage();
        await page.goto(`${scheme}://${HOST}:${port}/`);
        await page.locator('.door-card').waitFor();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await look(page);
    } finally {
        await closeRouted(ctx);
    }
}

async function checkCard(page, label, expect) {
    const n = await page.evaluate(measureCard);
    expect(label, n !== null, 'the page is gone: not checked');
    if (n !== null) judgeCard(label, n, expect);
}

/* Copies `text` as a person does, from a box on the page, and pastes it into the field by key. */
async function pasteInto(page, field, text) {
    await page.evaluate(copied => {
        const from = document.createElement('textarea');
        from.id = 'copied-from';
        from.value = copied;
        document.body.append(from);
        from.select();
    }, text);
    await withClipboard(async () => {
        await page.keyboard.press('Control+C');
        await field.press('Control+V');
    });
    await page.evaluate(() => document.getElementById('copied-from').remove());
}

/* Nothing the field draws shows, with its text selected or not: the boxes look the same without it. */
async function checkUnseen(page, label, expect) {
    const entry = page.locator('.code-entry');
    const drawn = () => entry.screenshot({ caret: 'initial' });
    for (const how of ['typed', 'selected']) {
        if (how === 'selected') await page.keyboard.press('Control+A');
        const withField = await drawn();
        await page.addStyleTag({ content: '.code-entry input { opacity: 0 !important }' });
        const without = await drawn();
        await page.evaluate(() => document.head.lastElementChild.remove());
        expect(label, withField.equals(without), `it shows through the boxes (${how})`);
    }
    await page.keyboard.press('End');
}

const checkForm = at =>
    onPage(at, async page => {
        const { label, shot, expect } = at;
        const field = page.getByRole('textbox', { name: 'Enter the code shown on your PC' });
        const pair = page.getByRole('button', { name: 'Pair', exact: true });
        await field.waitFor();
        /* what the boxes show, the page's shape with them so, and whether Pair is lit */
        const look = async (what, digits, marked = Math.min(digits.length, 7)) => {
            const n = await page.evaluate(measureForm);
            expect(
                label(what),
                n.marked.join() === `${marked}`,
                `marked: ${n.marked.join() || 'none'}`,
            );
            expect(label(what), n.shown === digits, `the boxes show "${n.shown}", not "${digits}"`);
            const lit = await pair.isEnabled();
            expect(label(what), lit === (digits.length === 8), `Pair is ${lit ? 'lit' : 'dimmed'}`);
            judgeForm(label(what), n, expect);
            await checkCard(page, label(what), expect);
            await shot(page, what);
        };
        const before = await page.evaluate(measureForm);
        expect(label('no focus'), before.marked.length === 0, 'a box is marked with no focus');
        const tap = async i => {
            const box = await page.locator('.code-box').nth(i).boundingBox();
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        };
        /* a tap on a box in the middle lands in the field, at the first empty box */
        await tap(5);
        await look('empty', '');
        await page.keyboard.type('40x7 18');
        await look('five-digits', '40718');
        await page.keyboard.press('Enter');
        await page.keyboard.type('2639');
        await look('eight-digits', '40718263');
        await checkUnseen(page, label('the field itself'), expect);
        await page.keyboard.press('Backspace');
        await look('backspace', '4071826');
        await page.keyboard.type('3');
        expect(label('typing'), at.sent.length === 0, 'a code was sent before Enter or Pair');
        await page.keyboard.press('Enter');
        const alert = page.getByRole('alert');
        await alert.waitFor();
        const between = await page.evaluate(() => {
            const at = s => document.querySelector(s).getBoundingClientRect();
            const said = at('[role="alert"]');
            return said.top >= at('.code-boxes').bottom && said.bottom <= at('.unpaired-go').top;
        });
        expect(label('refused'), between, 'the refusal is not between the boxes and Pair');
        await look('refused', '40718263');
        /* one wrong digit retyped */
        await tap(1);
        await look('picked', '40718263', 1);
        await page.keyboard.type('9');
        await look('retyped', '49718263');
        /* over the refused code, and into an empty field */
        await pasteInto(page, field, '1234 5678');
        await look('pasted', '12345678');
        await field.fill('');
        await pasteInto(page, field, '87654321');
        await look('pasted-no-space', '87654321');
        expect(label('sent'), at.sent.join() === '40718263', `sent ${at.sent.join() || 'nothing'}`);
    });

const checkHelp = at =>
    onPage(at, async page => {
        const { port, label, shot, expect } = at;
        const questions = page.locator('.unpaired-help h2 button');
        await questions.first().waitFor();
        const open = () =>
            questions.evaluateAll(all =>
                all.filter(q => q.getAttribute('aria-expanded') === 'true').map(q => q.textContent),
            );
        expect(label('the help'), (await open()).length === 0, 'an answer is open at the start');
        const heights = await questions.evaluateAll(all =>
            all.map(q => q.getBoundingClientRect().height),
        );
        const answers = answersOf(port);
        expect(
            label('the help'),
            heights.length === answers.length && heights.every(h => h >= MIN_TOUCH_PX),
            `its questions are ${heights.join(', ')}px high`,
        );
        for (const [i, { question, phrases }] of answers.entries()) {
            await questions.nth(i).press('Enter');
            const now = (await open()).join();
            expect(label(question), now === question, `open: ${now || 'none'}`);
            await checkCard(page, label(question), expect);
            await shot(page, `help-${i + 1}`);
            const found = await page.evaluate(measurePhrases, {
                phrases,
                narrowest: NARROWEST_CARD_PX,
            });
            judgePhrases(label(question), phrases, found, expect);
        }
        await questions.last().press('Enter');
        expect(label('the help'), (await open()).length === 0, 'its open answer does not close');
    });

const checkPlainHttp = at =>
    onPage(
        at,
        async page => {
            await page.getByText('Open this page at its secure address').waitFor();
            await checkCard(page, at.label('plain http'), at.expect);
            await at.shot(page, 'plain-http');
        },
        { scheme: 'http' },
    );

/* reset under an open page: opened with no primary device, the app would be let in */
async function checkReset(at) {
    let view = UNPAIRED;
    const look = async page => {
        await page.locator('.unpaired-form').waitFor();
        view = RESET;
        await page.getByRole('button', { name: 'Reload' }).waitFor();
        await checkCard(page, at.label('after a reset'), at.expect);
        await at.shot(page, 'reset');
    };
    await onPage(at, look, { pairing: route => route.fulfill({ json: view }) });
}

/* the PC never answers: the line stands for the few seconds before the app is let in */
const checkWaiting = at =>
    onPage(
        at,
        async page => {
            await page.getByText('Connecting to your PC…').waitFor();
            await checkCard(page, at.label('connecting'), at.expect);
        },
        { pairing: () => undefined },
    );
