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

/** The panels on offer, by the app's names, in order. */
export async function panelTabs(page) {
    const ids = await page.$$eval('[data-panel-tab]', els =>
        els.map(e => e.getAttribute('data-panel-tab')),
    );
    return ids.map(id => PANEL_LABEL[id]);
}

/** Opens a panel by the app's name for it. */
export async function openPanel(page, label) {
    await page.click(`[data-panel-tab="${idOf(label)}"]`);
}
