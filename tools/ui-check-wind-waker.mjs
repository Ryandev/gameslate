import { openPanel } from './ui-check-nav.mjs';

/* The Wind Waker's guide from the gamecube plugin (its TWW-16 to TWW-20), on the demo's save past
 * Fire Mountain in Dragon Roost Cavern: the next step, the songs' and pearls' slots, a song's
 * time, an item's entry and the dungeon chip. Not in the default games until a gamecube release
 * with the guide is pinned: run it with GAMESLATE_DEMO_GAMES=wind-waker and a local build. */
export async function checkWindWaker(page, game, expect) {
    await openPanel(page, 'Missions');
    await page.waitForTimeout(300);
    const next = page.locator('.guide-next-title');
    const nextText = (await next.count()) ? await next.first().innerText() : '';
    expect(
        game,
        nextText.includes('Thaw Ice Ring Isle'),
        `Missions: the next step was "${nextText}"`,
    );
    await openPanel(page, 'Ref');
    await page.waitForTimeout(300);
    const sec = name => page.locator(`.ref-acc:has(.ref-acc-title:text-is('${name}'))`);
    const slots = name => sec(name).locator('.mm-mask-slot');
    expect(
        game,
        (await slots('Songs').count()) === 6,
        `Ref: ${await slots('Songs').count()} song slots`,
    );
    expect(game, (await slots('Goddess Pearls').count()) === 3, 'Ref: not three pearl slots');
    expect(game, (await sec('Secrets').count()) === 1, 'Ref: no Secrets section');
    await slots('Songs').first().click();
    await page.waitForTimeout(200);
    const song = await page.locator('.quickref-panel').innerText();
    expect(game, song.includes('In 3/4'), "Ref: the Wind's Requiem doesn't give its time");
    await openPanel(page, 'Inventory');
    await page.waitForTimeout(300);
    await page.locator("div:has(> .sec-kicker:has-text('Items')) .mm-mask-slot").first().click();
    await page.waitForTimeout(200);
    const where = page.locator('.entry-where');
    const whereText = (await where.count()) ? await where.first().innerText() : '';
    expect(
        game,
        whereText.includes('Aryll'),
        `Inventory: the telescope's entry said "${whereText}"`,
    );
    await openPanel(page, 'Chat');
    await page.waitForTimeout(300);
    const chat = await page.locator('body').innerText();
    expect(game, chat.includes('Stuck in'), 'Chat: no dungeon chip in Dragon Roost Cavern');
}
