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

/* How long one click has to take before it's judged lost and made again. Only a pacing between
 * tries: the deadline, shared by all of them, is what ends the wait. */
const CLICK_RETRY_MS = 4_000;

/** Opens a panel by the app's name for it, and waits until that tab is the current one (the app
 * marks it aria-current="page"): a click that returned at once let a check measure the Map
 * where Inventory should have been (#169, SHELL-42).
 *
 * A click can be lost with nothing wrong in the app: Playwright's click is a press and a release
 * on the tab's place, and a bar redrawn between them (the stream status, the pack or the guides
 * arriving) takes no click, or a tab not yet live (`aria-disabled`, no handler: SHELL-23, 24)
 * swallows it. The app has no path of its own that leaves a chosen tab for the Map (#562), so a
 * tab that isn't current after a try is clicked again, within the same deadline, and each lost
 * click is said on the console so a rate shows. */
export async function openPanel(page, label, options = {}) {
    const timeoutMs = options.timeoutMs ?? TAB_OPEN_TIMEOUT_MS;
    const retryMs = options.retryMs ?? CLICK_RETRY_MS;
    const tab = `[data-panel-tab="${idOf(label)}"]`;
    /* one deadline for the clicks and the waits, so a tab that never renders fails within timeoutMs */
    const deadline = Date.now() + timeoutMs;
    const remaining = () => Math.max(1, deadline - Date.now());
    try {
        for (let lost = 0; ; lost++) {
            await page.click(tab, { timeout: remaining() });
            try {
                await page.waitForSelector(`${tab}[aria-current="page"]`, {
                    timeout: Math.min(retryMs, remaining()),
                });
                return;
            } catch (cause) {
                if (!isTimeout(cause) || deadline - Date.now() <= 1) throw cause;
                console.warn(`  ${label} click didn't take (try ${lost + 1}); clicking again`);
            }
        }
    } catch (cause) {
        /* only a timeout means the tab didn't open; anything else (a closed page, a bad selector)
         * is not that story and goes up unchanged */
        if (!isTimeout(cause)) throw cause;
        let message = `${label} tab didn't open`;
        try {
            message = tabFailureMessage(label, await page.evaluate(readTabState));
        } catch {
            /* the page is gone too: the short message stands */
        }
        throw new Error(message, { cause });
    }
}

const isTimeout = cause =>
    cause instanceof Error && (cause.name === 'TimeoutError' || cause.message.includes('Timeout'));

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
