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
