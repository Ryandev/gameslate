/* A made-up AI on the device, for the demo checks that need Chat: Chat is hidden until an AI is set
 * up (SETTINGS-867), and the asking buttons wait for one too (CHAT-13). Seed it only where Chat is
 * needed and take it away after, so the screenshots of the other pages stay as a player with no
 * AI sees them. */

import { openPanel, panelTabs, tabsWhenSettled } from './ui-check-nav.mjs';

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
    await page.route('https://api.openai.com/**', route => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
        if (route.request().url().endsWith('/models')) {
            return route.fulfill({ headers, json: { data: [{ id: 'gpt-4o' }] } });
        }
        return route.fulfill({ headers, contentType: 'text/event-stream', body: reply });
    });
}

/** The device with the AI set up and Chat open, for what `inChat` does; then the AI taken away again and the
 * page reloaded as a player with none would see it. Chat is on the bar only in between, and the tabs are
 * the game's own again before the next check lists them: a page just loaded still shows all five (DEMO-81). */
export async function withChat(page, { game, expect, waiting = {} }, inChat) {
    const before = await panelTabs(page, waiting);
    expect(
        game,
        !before.includes('Chat'),
        'the bar has a Chat tab with no AI set up (SETTINGS-867)',
    );
    await answerForSeededAi(page);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SETTINGS_KEY, SEEDED_AI]);
    await expectTabs([...before, 'Chat'], 'with an AI set up');
    await openPanel(page, 'Chat', waiting);
    await page.waitForTimeout(300);
    try {
        await inChat();
    } finally {
        await page.evaluate(k => localStorage.removeItem(k), SETTINGS_KEY);
        await expectTabs(before, 'with the AI taken away');
    }

    async function expectTabs(want, when) {
        await page.reload();
        const tabs = await tabsWhenSettled(page, want, waiting);
        const same = JSON.stringify(tabs) === JSON.stringify(want);
        expect(game, same, `${when} the bar's tabs were ${tabs}, not ${want} (SETTINGS-867)`);
    }
}
