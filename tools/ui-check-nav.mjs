/* Finding and opening panels in the UI checks, whether the game's theme shows tabs or plates:
 * every way to a panel (a tab, a plate's dot) carries data-panel-tab with the panel's id. */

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

/** Opens Settings (a page of the plates' loop, or the cog where a theme keeps tabs) and the
 * section named, which starts closed. */
export async function openSettings(page, section) {
    const dot = page.locator('[data-panel-tab="settings"]');
    if ((await dot.count()) > 0) await dot.first().click();
    else await page.locator('button[aria-label="Global settings"]').first().click();
    const head = page.locator('.settings-card > .ref-acc-head', { hasText: section });
    if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
}

/** Opens a panel by the app's name for it. */
export async function openPanel(page, label) {
    await page.click(`[data-panel-tab="${idOf(label)}"]`);
}
