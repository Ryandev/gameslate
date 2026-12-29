/*
 * STEAMENTRY-22 in the browser, MUTED: in the Steam entry (`?steam`) a switch pressed by the keyboard
 * makes its sound when the PC's answer has drawn it in its new state and not before, the sound for on
 * is not the sound for off, and an ordinary browser makes none. The page's AudioContext is replaced
 * before the page starts by one that records the notes it is asked for and makes no sound, so nothing
 * is ever played; at 1280 x 800 and 1920 x 1080 in Chromium and WebKit. The judge is
 * `switchSoundProblems`, tested in `tests/ui-check-steam-sound.test.ts`. A run that never saw a switch
 * change fails, and says so.
 */

import { closeRouted } from './close-routed.mjs';
import { seedSpoilers, spoilerPrefs } from './demo-spoilers.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

const SIZES = [
    { name: '1280x800', width: 1280, height: 800 },
    { name: '1920x1080', width: 1920, height: 1080 },
];
const STEP_MS = 10_000;
const SWITCH = 'Let other devices on this network connect';

const HOLD_MS = 900;

/* what is wrong with one press of the switch in the Steam entry */
function pressProblems(label, p) {
    const going = p.on ? 'on' : 'off';
    if (p.during.notes > 0)
        return [`${label}: a sound for the switch going ${going} began before the PC answered`];
    if (p.notes.length === 0) return [`${label}: no sound for the switch going ${going}`];
    if (p.notes.some(n => n.shown === p.before))
        return [
            `${label}: the sound for the switch going ${going} began while it still showed its old state`,
        ];
    return [];
}

/** What a run measured, for one way in: `presses` for each press of the switch ({ on, before, changedAt,
 * during: { shown, notes }, notes }): `before` is what the switch showed when pressed, `during` what it
 * showed and how many notes had been asked for half way through the PC's held answer, `notes` the
 * frequencies asked for after ({ hz, shown }, `shown` being what the switch showed at that instant),
 * and `real` whether a real audio context was ever made. Returns the problems, none when well.
 * `steam` is whether the page was opened by the Steam entry. */
export function switchSoundProblems(label, { steam, presses, real }) {
    const problems = [];
    if (real) problems.push(`${label}: a real audio context was made: the check must run muted`);
    if (presses.length < 2 || presses.some(p => p.changedAt === null))
        return [
            ...problems,
            `${label}: the check never met its subject: the switch did not change on both presses`,
        ];
    if (presses.some(p => p.during.shown !== p.before))
        return [
            ...problems,
            `${label}: the check never met its subject: the switch changed while the PC's answer was held`,
        ];
    if (!steam) {
        const heard = presses.flatMap(p => p.notes);
        if (heard.length > 0)
            problems.push(`${label}: an ordinary browser made a sound (${heard.length} notes)`);
        return problems;
    }
    for (const p of presses) problems.push(...pressProblems(label, p));
    const [a, b] = presses;
    const same =
        a.notes.length === b.notes.length && a.notes.every((n, i) => n.hz === b.notes[i].hz);
    if (a.notes.length > 0 && b.notes.length > 0 && same)
        problems.push(`${label}: the sounds for on and off are the same`);
    return problems;
}

/* run before the page: records the notes and what the switch showed as each was asked for; makes nothing */
function installMutedAudio(label) {
    window.__notes = [];
    const shown = () =>
        [...document.querySelectorAll('[role="switch"]')]
            .find(s => (s.textContent ?? '').includes(label))
            ?.getAttribute('aria-checked') ?? null;
    class Muted {
        constructor() {
            this.currentTime = 0;
            this.state = 'running';
            this.destination = {};
        }
        resume() {
            return Promise.resolve();
        }
        createOscillator() {
            return {
                frequency: { value: 0 },
                type: 'sine',
                connect() {},
                stop() {},
                start() {
                    window.__notes.push({ hz: this.frequency.value, shown: shown() });
                },
            };
        }
        createGain() {
            return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} };
        }
    }
    window.AudioContext = Muted;
    window.webkitAudioContext = Muted;
}

async function reach(what, step) {
    try {
        await step();
    } catch (err) {
        throw new Error(
            `the steam-sound check never met its subject: ${what} was not reached (${err.message.split('\n')[0]})`,
        );
    }
}

/* one press of the switch by Enter, the PC's answer held for HOLD_MS (see measureWay): what it showed
 * and how many notes there were half way through the hold, when it showed the new state, and the notes */
async function pressOnce(page, toggle) {
    const before = await toggle.getAttribute('aria-checked');
    await page.evaluate(
        ([label, was]) => {
            window.__notes = [];
            window.__changedAt = null;
            const find = () =>
                [...document.querySelectorAll('[role="switch"]')].find(s =>
                    (s.textContent ?? '').includes(label),
                );
            const seen = new window.MutationObserver(() => {
                if (window.__changedAt === null && find()?.getAttribute('aria-checked') !== was)
                    window.__changedAt = window.performance.now();
            });
            seen.observe(document.body, { subtree: true, childList: true, attributes: true });
        },
        [SWITCH, before],
    );
    await toggle.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(HOLD_MS / 2);
    const during = await page.evaluate(
        label => ({
            shown:
                [...document.querySelectorAll('[role="switch"]')]
                    .find(s => (s.textContent ?? '').includes(label))
                    ?.getAttribute('aria-checked') ?? null,
            notes: window.__notes.length,
        }),
        SWITCH,
    );
    await page
        .waitForFunction(() => window.__changedAt !== null, null, { timeout: STEP_MS })
        .catch(() => null);
    await page.waitForTimeout(500);
    const got = await page.evaluate(() => ({
        changedAt: window.__changedAt,
        notes: window.__notes,
    }));
    return { ...got, before, during, on: before !== 'true' };
}

async function measureWay(browser, { port, game }, size, steam) {
    const ctx = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        deviceScaleFactor: 1,
    });
    try {
        ctx.setDefaultTimeout(STEP_MS);
        await ctx.addInitScript(installMutedAudio, SWITCH);
        await seedSpoilers(ctx, spoilerPrefs([game], 'all'));
        const page = await ctx.newPage();
        /* the PC's answer to the switch is held, so what the page showed at the press is provably the
         * old state and a sound made at the press is told from one made at the draw */
        await page.route('**/api/network', async route => {
            if (route.request().method() === 'POST')
                await new Promise(done => setTimeout(done, HOLD_MS));
            await route.continue();
        });
        await page.goto(`http://localhost:${port}/${steam ? '?steam' : ''}`);
        await reach('the app', () => page.waitForSelector('[data-panel-tab="settings"]'));
        const card = await openSettingsPage(page, 'share');
        const toggle = card.locator('.share-section').getByRole('switch', { name: SWITCH });
        await reach('the network switch', () => toggle.waitFor());
        const first = await pressOnce(page, toggle);
        const second = await pressOnce(page, toggle);
        /* the page's audio is still the recorder, never a real one */
        const real = await page.evaluate(() => window.AudioContext.name !== 'Muted');
        return { steam, presses: [first, second], real };
    } finally {
        await closeRouted(ctx);
    }
}

/** STEAMENTRY-22: the switch sounds, muted, at both sizes, in the Steam entry and not elsewhere. */
export async function checkSteamSound(engines, { game, port, expect }) {
    for (const [engine, browser] of Object.entries(engines)) {
        for (const size of SIZES) {
            for (const steam of [true, false]) {
                const label = `${game}, switch sound at ${size.name}, ${steam ? 'the Steam entry' : 'an ordinary browser'}, ${engine}`;
                try {
                    const m = await measureWay(browser, { port, game }, size, steam);
                    const problems = switchSoundProblems(label, m);
                    expect(label, problems.length === 0, problems.join('; '));
                } catch (err) {
                    expect(label, false, err.message);
                }
            }
        }
    }
}
