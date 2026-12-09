/* Ref's sections open, count and close (yarn ui:demo; tools/ui-check-demo.mjs). */

import path from 'node:path';
import { openPanel } from './ui-check-nav.mjs';

export async function checkZeldaReference(page, game, expect, OUT_DIR) {
    // Ref tab: accordion of >=4 sections; songs may be split across sections (OoT: songs + warps)
    await openPanel(page, 'Ref');
    await page.waitForTimeout(300);
    const sections = await page.locator('.quickref-panel .ref-acc').count();
    expect(game, sections >= 4, `expected >=4 Ref sections, got ${sections}`);
    const heads = page.locator('.quickref-panel .ref-acc-head');
    for (let i = 0; i < (await heads.count()); i++) {
        if ((await heads.nth(i).getAttribute('aria-expanded')) === 'false')
            await heads.nth(i).click();
    }
    await page.waitForTimeout(150);
    const openBodies = await page.locator('.quickref-panel .ref-acc-body').count();
    expect(game, openBodies === sections, `expanded ${openBodies}/${sections} Ref sections`);
    /* a gated section (songs: cards, or slots as a quest screen) counts the learned in its badge */
    const gated = '.quickref-panel .ref-acc:has(.quickref-filter-bar)';
    const learnedLabel = await page.locator(`${gated} .ref-acc-badge`).first().innerText();
    expect(
        game,
        !learnedLabel.startsWith('0/'),
        `demo state has songs but Ref shows "${learnedLabel}"`,
    );
    // "All" in every gated section shows every song, learned or not
    const allPills = page.locator(
        `.quickref-panel .quickref-filter-bar [role="tab"]:has-text('All')`,
    );
    for (let i = 0; i < (await allPills.count()); i++) await allPills.nth(i).click();
    await page.waitForTimeout(150);
    const songs = await page.locator(`${gated} :is(.mm-song-card, .mm-mask-slot)`).count();
    expect(game, songs >= 12, `expected >=12 songs across Ref sections, got ${songs}`);
    // collapsing every section hides all bodies
    for (let i = 0; i < (await heads.count()); i++) {
        if ((await heads.nth(i).getAttribute('aria-expanded')) === 'true')
            await heads.nth(i).click();
    }
    await page.waitForTimeout(100);
    expect(
        game,
        (await page.locator('.quickref-panel .ref-acc-body').count()) === 0,
        'section bodies still visible after collapsing every section',
    );
    await page.screenshot({ path: path.join(OUT_DIR, `demo-${game}-ref.png`), fullPage: true });
}

/** The stone and medallion slots on Quest, as "stones+medallions"; back on Inventory after. */
export async function countQuestStones(page) {
    await openPanel(page, 'Ref');
    await page.waitForTimeout(300);
    const sec = name => page.locator(`.ref-acc:has(.ref-acc-title:text-is('${name}'))`);
    for (const name of ['Spiritual Stones', 'Sage Medallions']) {
        const head = sec(name).locator('.ref-acc-head');
        if ((await head.count()) && (await head.getAttribute('aria-expanded')) === 'false')
            await head.click();
    }
    const grid = name => sec(name).locator('.mm-mask-slot');
    const got = `${await grid('Spiritual Stones').count()}+${await grid('Sage Medallions').count()}`;
    await openPanel(page, 'Inventory');
    await page.waitForTimeout(300);
    return got;
}
