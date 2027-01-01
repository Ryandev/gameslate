import { openPanel } from './ui-check-nav.mjs';

/* MISSIONS-74 (narrowing MISSIONS-12): a game with no written guide but main missions draws no empty
 * objectives card above them, and its Missions page still lists them (a check that met nothing fails) */
export async function checkNoGuide(page, game, expect) {
    await openPanel(page, 'Missions');
    await page.waitForTimeout(300);
    const count = selector => page.locator(selector).count();
    expect(game, (await count('.goal-section .empty-note')) === 0, 'Missions has an empty card');
    expect(game, (await count('.goal-item-main')) > 0, 'Missions lists nothing');
}
