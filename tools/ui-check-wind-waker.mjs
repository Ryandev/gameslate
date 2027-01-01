import { withChat } from './demo-ai.mjs';
import { openPanel } from './ui-check-nav.mjs';
import { untilSo } from './ui-check-still.mjs';

/* The Wind Waker's guide from the gamecube plugin (its TWW-16 to TWW-20), on the demo's save past
 * Fire Mountain in Dragon Roost Cavern: the next step, the manual's pages (its TWW-74 to
 * TWW-77) with the songs, a song's time and the pearls, an item's entry and the dungeon chip. */
const PAGES = [
    'Story',
    'Characters',
    'Controls',
    'Songs',
    'Items',
    'Quest status',
    'The way on',
    'Secrets',
];

async function checkManual(page, game, expect) {
    await openPanel(page, 'Ref');
    await page.waitForTimeout(300);
    const bar = await page.locator('.ref-bar-entry').allTextContents();
    /* Enemies waits for the player's build, which the demo hasn't made */
    expect(game, bar.join() === PAGES.join(), `Ref: the manual's pages were ${bar.join(', ')}`);
    const open = async name => {
        await page
            .locator('.ref-bar-entry')
            .filter({ hasText: new RegExp(`^${name}$`) })
            .click();
        await page.waitForTimeout(200);
        return page.locator(`.ref-page[aria-label="${name}"]`);
    };
    const songs = await (await open('Songs')).innerText();
    expect(game, songs.includes('Wind’s Requiem'), 'Ref: no Wind’s Requiem among the songs');
    expect(game, songs.includes('In 3/4'), "Ref: the Wind's Requiem doesn't give its time");
    const quest = await (await open('Quest status')).innerText();
    const pearls = ['Nayru’s', 'Din’s', 'Farore’s'].filter(p => quest.includes(`${p} Pearl`));
    expect(game, pearls.length === 3, `Ref: the pearls shown were ${pearls.join(', ')}`);
    const wayOn = await open('The way on');
    expect(game, (await wayOn.count()) === 1, 'Ref: The way on opens nothing');
}

export async function checkWindWaker(page, game, expect) {
    await openPanel(page, 'Missions');
    await page.waitForTimeout(300);
    const next = page.locator('.guide-next-title');
    const nextText = (await next.count()) ? await next.first().innerText() : '';
    expect(
        game,
        nextText.includes('Learn the Earth God’s Lyric'),
        `Missions: the next step was "${nextText}"`,
    );
    await checkManual(page, game, expect);
    await openPanel(page, 'Inventory');
    await page.waitForTimeout(300);
    await page.locator("div:has(> .sec-kicker:has-text('Items')) .mm-mask-slot").first().click();
    const where = page.locator('.mm-mask-detail .fact.is-where');
    await untilSo(async () => (await where.count()) > 0);
    const whereText = (await where.count()) ? await where.first().innerText() : '';
    expect(
        game,
        whereText.includes('Aryll'),
        `Inventory: the telescope's entry said "${whereText}"`,
    );
    await withChat(page, { game, expect }, async () => {
        const chat = await page.locator('body').innerText();
        expect(game, chat.includes('Stuck in'), 'Chat: no dungeon chip in Dragon Roost Cavern');
    });
}
