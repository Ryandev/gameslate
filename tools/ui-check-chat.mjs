import { openPanel } from './ui-check-nav.mjs';

/* Doom's Chat, open on a device with an AI set up (withChat): its chips, a chip's reply, and the turn
 * kept over a reload. */
export async function checkDoomChat(page, game, expect) {
    const chat = await page.locator('body').innerText();
    /* the level guide's own goal (idtech1 0.10.0) takes the exit chip's place: chips hold four */
    for (const chip of ['Secrets left (4)', 'Reach the exit']) {
        expect(game, chat.includes(chip), `chat chip "${chip}" missing`);
    }

    /* Asking via a chip answers (the made-up AI is answered by withChat) and the turn survives a reload. */
    await page.click("button:has-text('Reach the exit')");
    const reply = page.locator('.msg-reply-text').last();
    await reply.waitFor({ timeout: 5000 }).catch(() => undefined);
    expect(game, (await page.locator('.msg-user').count()) >= 1, 'chip did not post a user turn');
    expect(
        game,
        ((await reply.count()) ? (await reply.innerText()).trim() : '') !== '',
        'chip got no reply',
    );
    await page.reload();
    await openPanel(page, 'Chat');
    await page.waitForTimeout(300);
    expect(game, (await page.locator('.msg-reply-text').count()) >= 1, 'chat turns lost on reload');
}
