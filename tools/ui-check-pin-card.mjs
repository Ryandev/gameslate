import { openPanel } from './ui-check-nav.mjs';
import { tapPin } from './ui-check-gestures.mjs';

/* A made-up AI on the device (CHAT-13): the asking buttons wait for one. */
const SEEDED_AI = JSON.stringify({
    kind: 'openai',
    apiKey: 'sk-ui-demo-made-up',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o',
    tokensPerDay: 100000,
});

/* Settings asks the AI for its models with the key it is given, and the key stays set for the
 * checks after this one. Answered here, so no demo calls out: the real 401 failed a run whenever
 * it came back before the page closed. */
async function answerForSeededAi(page) {
    await page.route('https://api.openai.com/**', route =>
        route.fulfill({
            headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
            json: { data: [{ id: 'gpt-4o' }] },
        }),
    );
}

/** Opens the first map pin a player can tap and returns its card, or null when none opens one. */
async function openPinCard(page) {
    await openPanel(page, 'Map');
    const pins = page.locator('.map-landmark');
    await pins
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => undefined);
    for (let i = 0; i < (await pins.count()); i++) {
        if (!(await tapPin(pins.nth(i)))) continue;
        const opened = await page
            .locator('.spot-popover')
            .waitFor({ timeout: 1000 })
            .then(() => true)
            .catch(() => false);
        if (opened) return page.locator('.spot-popover');
    }
    return null;
}

/* Tapping a pin opens its card (hint, Mark as done, and Ask AI once an AI is set up); its X closes
 * it, and there is no Dismiss (MAP-355). With no AI set up the card has no Ask AI (CHAT-13). */
export async function checkPinPopover(page, game, expect) {
    await openPanel(page, 'Map');
    if ((await page.locator('.map-landmark').count()) === 0) return; // this demo map has no pins
    const bare = await openPinCard(page);
    expect(game, bare !== null, 'no map pin a player could tap opened its card');
    if (!bare) return;
    expect(
        game,
        (await bare.locator('button', { hasText: 'Ask AI' }).count()) === 0,
        'pin card has an Ask AI with no AI set up (CHAT-13)',
    );
    await bare.locator('button[aria-label="Close hint card"]').click();
    await answerForSeededAi(page);
    await page.evaluate(ai => localStorage.setItem('gameslate.llmSettings', ai), SEEDED_AI);
    await page.reload();
    await page.waitForSelector('[data-panel-tab]');
    const card = await openPinCard(page);
    expect(game, card !== null, 'no map pin opened its card once an AI was set up');
    if (!card) return;
    const buttons = text => card.locator('button', { hasText: text }).count();
    expect(game, (await buttons('Ask AI')) > 0, 'pin card has no Ask AI with an AI set up');
    expect(game, (await buttons('Dismiss')) === 0, 'pin card has a Dismiss beside its X (MAP-355)');
    const guided = card.locator('button', { hasText: 'Guided step' });
    if (await guided.count()) {
        await guided.click();
        expect(
            game,
            (await card.locator('.spot-hint-copy.step2').count()) > 0,
            'Guided step showed nothing',
        );
    }
    await card.locator('button[aria-label="Close hint card"]').click();
    expect(
        game,
        (await page.locator('.spot-popover').count()) === 0,
        'the X left the pin card open',
    );
}
