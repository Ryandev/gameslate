/*
 * SETTINGS-32 in the browser: Chat AI's usage bars, on a device that has used 950 of a
 * 1,000-token daily limit and has a 100,000-token monthly one. Runs in a second tab of the same
 * context (which shares its storage), so the page under test keeps its state; afterwards the
 * AI settings and the count are put back as they were. The key is made up and its provider is
 * answered here. Each game's theme is measured: the bars take its colours.
 */

import path from 'node:path';
import { contrast } from './css-colour.mjs';
import { openSettingsPage } from './ui-check-nav.mjs';

const USAGE_KEY = 'gameslate.aiUsage';
const SETTINGS_KEY = 'gameslate.llmSettings';
const PROVIDER = 'https://api.openai.com';
const MODEL = 'gpt-4o';
const DAY_LIMIT = 1000;
const MONTH_LIMIT = 100_000;
const USED = 950;
/* a bar thin enough to vanish on a phone isn't a bar */
const MIN_BAR_PX = 6;
/* WCAG 1.4.11: a graphic's parts against what's beside them */
const MIN_GRAPHIC_CONTRAST = 3;

/** Today's count as the app stores it, in the page's own calendar. */
function seedUsage({ key, used }) {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    localStorage.setItem(
        key,
        JSON.stringify({
            day: `${month}-${pad(now.getDate())}`,
            dayTokens: used,
            month,
            monthTokens: used,
            uncountedReplies: 0,
        }),
    );
}

function measureBars() {
    const probe = name => {
        const i = document.createElement('i');
        i.style.color = `var(${name})`;
        /* in Settings: it wears its own colours, not the game's (SETTINGS-155) */
        document.querySelector('.settings-own').append(i);
        const c = window.getComputedStyle(i).color;
        i.remove();
        return c;
    };
    return {
        accent: probe('--accent'),
        danger: probe('--danger'),
        bars: [...document.querySelectorAll('.ai-usage [role="meter"]')].map(m => {
            const fill = m.querySelector('.ai-meter-fill');
            const box = m.getBoundingClientRect();
            return {
                label: m.getAttribute('aria-label'),
                warn: m.classList.contains('is-warn'),
                height: box.height,
                share: fill ? fill.getBoundingClientRect().width / m.clientWidth : 0,
                fill: fill ? window.getComputedStyle(fill).backgroundColor : '',
                track: window.getComputedStyle(m).backgroundColor,
                words: m.closest('.ai-usage-bar')?.querySelector('.ai-usage-line')?.textContent,
            };
        }),
    };
}

/* a finished setup but for its limits, which are typed here (SETTINGS-836) */
const SEEDED_AI = JSON.stringify({
    kind: 'openai',
    apiKey: 'sk-ui-demo-made-up',
    baseUrl: `${PROVIDER}/v1`,
    model: MODEL,
});

const answerForSeededAi = page =>
    page.route(`${PROVIDER}/**`, route =>
        route.fulfill({
            headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
            json: { data: [{ id: MODEL }] },
        }),
    );

async function setLimits(page, day, month) {
    await page.locator('.choice-row', { hasText: 'Set my own limit' }).click();
    await page.getByLabel('Daily limit (tokens)').fill(day);
    await page.getByLabel('Monthly limit (tokens)').fill(month);
}

export async function checkAiUsageBars(page, game, expect, outDir) {
    /* the device's own count, put back as it was afterwards */
    const before = await page.evaluate(
        keys => keys.map(key => [key, localStorage.getItem(key)]),
        [USAGE_KEY, SETTINGS_KEY],
    );
    await page.evaluate(seedUsage, { key: USAGE_KEY, used: USED });
    await page.evaluate(
        ([key, value]) => localStorage.setItem(key, value),
        [SETTINGS_KEY, SEEDED_AI],
    );
    const tab = await page.context().newPage();
    try {
        await answerForSeededAi(tab);
        await tab.goto(page.url());
        await tab.waitForSelector('[data-panel-tab]');
        await openSettingsPage(tab, 'ai');
        await setLimits(tab, String(DAY_LIMIT), String(MONTH_LIMIT));
        await tab.waitForTimeout(150);
        const m = await tab.evaluate(measureBars);
        const [day, month] = m.bars;
        /* SETTINGS-32 */
        expect(game, m.bars.length === 2, `Chat AI: ${m.bars.length} usage bars, not 2`);
        if (day && month) {
            /* SETTINGS-32 */
            expect(game, day.warn && !month.warn, 'Chat AI: the 95% bar alone should warn');
            /* SETTINGS-32 */
            expect(
                game,
                day.fill === m.accent,
                `Chat AI: the warning bar is ${day.fill}, not the accent`,
            );
            expect(
                game,
                month.fill !== m.accent && month.fill !== m.danger,
                'Chat AI: a bar far from its limit is coloured as a warning',
            );
            expect(
                game,
                Math.abs(day.share - USED / DAY_LIMIT) < 0.02,
                `Chat AI: the daily bar is ${Math.round(day.share * 100)}% full, not 95%`,
            );
            expect(
                game,
                day.words === 'Today: 950 of 1,000 tokens',
                `Chat AI: the daily bar's words were "${day.words}"`,
            );
            for (const bar of [day, month]) {
                expect(
                    game,
                    bar.height >= MIN_BAR_PX,
                    `Chat AI: "${bar.label}" is ${bar.height}px tall`,
                );
                const ratio = contrast(bar.fill, bar.track);
                expect(
                    game,
                    ratio >= MIN_GRAPHIC_CONTRAST,
                    `Chat AI: "${bar.label}"'s fill is ${ratio.toFixed(1)}:1 on its track`,
                );
            }
        }
        await tab
            .locator('.ai-usage')
            .screenshot({ path: path.join(outDir, `demo-${game}-ai-usage.png`) });
    } finally {
        await tab.close();
        await page.evaluate(kept => {
            for (const [key, value] of kept)
                if (value === null) localStorage.removeItem(key);
                else localStorage.setItem(key, value);
        }, before);
    }
}
