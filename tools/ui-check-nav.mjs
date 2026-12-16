/* Finding and opening panels in the UI checks: every way to a page (a tab, the bar's cog for
 * Settings) carries data-panel-tab with its id. */

/** The app's own tab names, which the checks speak in. */
export const PANEL_LABEL = {
    map: 'Map',
    inventory: 'Inventory',
    missions: 'Missions',
    reference: 'Ref',
    chat: 'Chat',
};

const idOf = label => {
    const id = Object.keys(PANEL_LABEL).find(k => PANEL_LABEL[k] === label);
    if (!id) throw new Error(`no panel is called ${label}`);
    return id;
};

/** The panels on offer, by the app's names, in order (Settings, a page of the loop, isn't one). */
export async function panelTabs(page) {
    const ids = await page.$$eval('[data-panel-tab]', els =>
        els.map(e => e.getAttribute('data-panel-tab')),
    );
    return ids.filter(id => id !== 'settings').map(id => PANEL_LABEL[id]);
}

/** Opens Settings (the bar's cog) and the section named, which starts closed. */
export async function openSettings(page, section) {
    await page.locator('[data-panel-tab="settings"]').first().click();
    const head = page.locator('.settings-card > .ref-acc-head', { hasText: section });
    if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
}

/** Opens a panel by the app's name for it. */
export async function openPanel(page, label) {
    await page.click(`[data-panel-tab="${idOf(label)}"]`);
}

/*
 * Runs `visit` on each of the open page's sub-tabs (Missions' Main and Side Quests), with the
 * tab's name, or once with null when it has none. Whichever an earlier check left picked hides
 * the others: Main Quests' Next box went unmeasured until 2026-12-09, and an empty objectives
 * line on the gold until 2026-12-10.
 */
export async function forEachSubtab(page, visit) {
    const tabs = page.locator(
        'main .inv-subtab:not(:disabled):visible, .fm-main .inv-subtab:not(:disabled):visible',
    );
    const names = await tabs.allTextContents();
    if (names.length === 0) return visit(null);
    for (const name of names) {
        await tabs.filter({ hasText: name }).first().click();
        await page.waitForTimeout(250);
        await visit(name.trim());
    }
}

/** Sets the running game's spoiler level in Settings → Spoilers (SPOILERS-01), by its value. */
export async function setSpoilerLevel(page, level) {
    await openSettings(page, 'Spoilers');
    await page.locator('.spoiler-level select').selectOption(level);
    await page.waitForTimeout(200);
}
