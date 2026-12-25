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

/* How long a page has to show the toast before there is taken to be none. */
const REBUILD_TOAST_SETTLE_MS = 4000;

/**
 * Closes the rebuild toast (SHELL-53) with its Dismiss button, as a player would, when it is up:
 * it lies over card heads at a phone's width while a game's maps are older than its plugin's
 * (the demo's 2ship2harkinian, DEMO_OLDER_MAPS), and a click on a head under it never lands.
 * Every check that clicks a card head goes through this, whichever way it reached the page.
 */
export async function dismissRebuildToast(page) {
    const toast = page.locator('.rebuild-toast').first();
    /* it renders when the plugin and maps data arrive, after the tabs: wait a bounded while */
    try {
        await toast.waitFor({ state: 'visible', timeout: REBUILD_TOAST_SETTLE_MS });
    } catch (cause) {
        /* Recovered: a game whose maps are current has no toast, which shows as this timeout. */
        if (cause instanceof Error && cause.name === 'TimeoutError') return;
        throw cause;
    }
    await page.locator('.rebuild-toast [aria-label="Dismiss"]').first().click();
    await toast.waitFor({ state: 'detached' });
}

/** Opens Settings (the bar's cog), the rebuild toast closed as a player would. */
export async function openSettingsPage(page) {
    await page.locator('[data-panel-tab="settings"]').first().click();
    await dismissRebuildToast(page);
}

/** Opens Settings (the bar's cog) and the section named, which starts closed. */
export async function openSettings(page, section) {
    await openSettingsPage(page);
    const head = page.locator('.settings-card > .ref-acc-head', { hasText: section });
    if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
}

/* How long a clicked tab has to become the current one: generous, since a loaded machine runs
 * WebKit slowly (SHELL-42). */
const TAB_OPEN_TIMEOUT_MS = 30_000;

/** What the page shows of its tabs, read in the browser: the tab marked current, every tab
 * rendered, and whether a "loading the pack" notice is still up (PackPending, SHELL-30). */
const readTabState = () => ({
    current:
        document
            .querySelector('[data-panel-tab][aria-current="page"]')
            ?.getAttribute('data-panel-tab') ?? null,
    tabs: [...document.querySelectorAll('[data-panel-tab]')].map(e =>
        e.getAttribute('data-panel-tab'),
    ),
    packPending: document.querySelector('.pack-pending') !== null,
});

/** The words for a tab that didn't open: which tab is current instead, which are shown (usePanelNav
 * moves to the first one when the open tab leaves the list as the pack arrives), and whether the
 * pack had loaded (no pending notice; a Map in front shows none, so "yes" there is only likely). */
export function tabFailureMessage(label, state) {
    const current = state.current ?? 'none';
    const shown = state.tabs.length > 0 ? state.tabs.join(', ') : 'none';
    const loaded = state.packPending ? 'no' : 'yes';
    return `${label} tab didn't open (current tab: ${current}; tabs shown: ${shown}; pack loaded: ${loaded})`;
}

/** Opens a panel by the app's name for it, and waits until that tab is the current one (the app
 * marks it aria-current="page"): a click that returned at once let a check measure the Map
 * where Inventory should have been (#169, SHELL-42). */
export async function openPanel(page, label, options = {}) {
    const timeoutMs = options.timeoutMs ?? TAB_OPEN_TIMEOUT_MS;
    const tab = `[data-panel-tab="${idOf(label)}"]`;
    /* one deadline for the click and the wait, so a tab that never renders fails within timeoutMs */
    const deadline = Date.now() + timeoutMs;
    const remaining = () => Math.max(1, deadline - Date.now());
    try {
        await page.click(tab, { timeout: remaining() });
        await page.waitForSelector(`${tab}[aria-current="page"]`, { timeout: remaining() });
    } catch (cause) {
        /* only a timeout means the tab didn't open; anything else (a closed page, a bad selector)
         * is not that story and goes up unchanged */
        const timedOut =
            cause instanceof Error &&
            (cause.name === 'TimeoutError' || cause.message.includes('Timeout'));
        if (!timedOut) throw cause;
        let message = `${label} tab didn't open`;
        try {
            message = tabFailureMessage(label, await page.evaluate(readTabState));
        } catch {
            /* the page is gone too: the short message stands */
        }
        throw new Error(message, { cause });
    }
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
