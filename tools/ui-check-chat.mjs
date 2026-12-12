/* CHAT-05: on a device with no AI set up (the demo's), Chat shows the no-AI note where the
 * question box would be, and no question box (yarn ui:demo, with Chat open). */

export async function checkNoAiNote(page, game, expect) {
    const notes = await page.locator('.chat-footer .no-ai-note').count();
    expect(game, notes === 1, `Chat: ${notes} no-AI notes where the question box goes, not 1`);
    const boxes = await page.locator('.composer-input').count();
    expect(game, boxes === 0, 'Chat: a question box with no AI set up');
}
