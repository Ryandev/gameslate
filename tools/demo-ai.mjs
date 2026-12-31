/* A made-up AI on the device, for the demo checks that need Chat: Chat is hidden until an AI is set
 * up (SETTINGS-867), and the asking buttons wait for one too (CHAT-13). Seed it only where Chat is
 * needed and take it away after, so the screenshots of the other pages stay as a player with no
 * AI sees them. */

import { openPanel } from './ui-check-nav.mjs';

const SETTINGS_KEY = 'mabel.llmSettings';

export const SEEDED_AI = JSON.stringify({
    kind: 'openai',
    apiKey: 'sk-ui-demo-made-up',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o',
    tokensPerDay: 100000,
});

/** Answers what the page asks the made-up AI for, so no demo calls out: the list of models is
 * served, and a question gets a short streamed reply. */
export async function answerForSeededAi(page) {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const chunk = { choices: [{ delta: { content: 'Head for the exit.' } }] };
    const reply = [`data: ${JSON.stringify(chunk)}`, 'data: [DONE]', ''].join('\n\n');
    await page.route('https://api.openai.com/**', route =>
        route.request().method() === 'OPTIONS'
            ? route.fulfill({ headers, status: 204 })
            : route.request().url().endsWith('/models')
              ? route.fulfill({ headers, json: { data: [{ id: 'gpt-4o' }] } })
              : route.fulfill({ headers, contentType: 'text/event-stream', body: reply }),
    );
}

const chatTabs = page => page.locator('[data-panel-tab="chat"]').count();

/** The device with the AI set up and Chat open, for what `inChat` does; then the AI taken away again and the
 * page reloaded as a player with none would see it. Chat is on the bar only in between. */
export async function withChat(page, game, expect, inChat) {
    expect(
        game,
        (await chatTabs(page)) === 0,
        'the bar has a Chat tab with no AI set up (SETTINGS-867)',
    );
    await answerForSeededAi(page);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SETTINGS_KEY, SEEDED_AI]);
    await page.reload();
    await page.waitForSelector('[data-panel-tab]');
    expect(
        game,
        (await chatTabs(page)) === 1,
        'the bar has no Chat tab with an AI set up (SETTINGS-867)',
    );
    await openPanel(page, 'Chat');
    await page.waitForTimeout(300);
    try {
        await inChat();
    } finally {
        await page.evaluate(k => localStorage.removeItem(k), SETTINGS_KEY);
        await page.reload();
        await page.waitForSelector('[data-panel-tab]');
    }
}
