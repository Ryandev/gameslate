/* Finding and opening panels in the UI checks: every way to a page (a tab, the bar's cog for
 * Settings) carries data-panel-tab with its id. */

import { performance } from 'node:perf_hooks';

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

/** Settings' pages, as the app's closed list names them (SETTINGS_PAGES in
 * packages/web/src/settings/settings-route.ts; tests/ui-check-nav.test.ts holds the two equal).
 * The checks speak in these ids, never in a page's title. */
export const SETTINGS_PAGE_IDS = [
    'needs',
    'connection',
    'games',
    'plugins',
    'permissions',
    'share',
    'screen',
    'spoilers',
    'ai',
    'reading',
    'storage',
    'updates',
    'about',
    'uninstall',
];

/** Settings' list of pages, from wherever Settings is: the bar's cog, then the first breadcrumb
 * when a page is already shown (SETTINGS-157). The one way the checks reach the list. */
export async function openSettingsHome(page) {
    await page.locator('[data-panel-tab="settings"]').first().click();
    const home = page.locator('.settings-crumbs a', { hasText: 'Settings' });
    if ((await home.count()) > 0) await home.first().click();
}

/** The page shown by Settings (`.settings-card`), after opening it by `id`, from wherever Settings
 * is: the bar's cog, the list (through the first breadcrumb when a page is already shown), the
 * row (SETTINGS-157). The one way the checks open a Settings page. */
export async function openSettingsPage(page, id) {
    if (!SETTINGS_PAGE_IDS.includes(id)) throw new Error(`Settings has no page called ${id}`);
    await openSettingsHome(page);
    await page.locator(`.settings-row[data-page="${id}"]`).click();
    const card = page.locator('.settings-card');
    await card.waitFor({ timeout: 5000 });
    return card;
}

/* What Settings → Plugins shows, read in the browser (and in jsdom by tests/ui-check-nav.test.ts,
 * against the real components' markup): a plugin's page, the list of rows, or neither yet. It is
 * run from its source text, so it holds its selectors as literals and nothing from this module. */
export function readPluginsView(doc) {
    const page = doc.querySelector('.plugin-page');
    if (page)
        return {
            kind: 'page',
            title: page.querySelector('.plugin-page-title')?.textContent?.trim() ?? '',
        };
    const names = [...doc.querySelectorAll('a.plugin-row')].map(
        row => row.querySelector('.settings-row-title')?.textContent?.trim() ?? '',
    );
    return names.length > 0 ? { kind: 'list', names } : { kind: 'none' };
}

/** What to do next to reach plugin `name`'s page (or, with null, the list): 'done', 'back' (a page is
 * open: the playing game's opens by itself, SETTINGS-323, and may land after the list showed),
 * 'row' (tap row `index`) or 'wait' (the list isn't drawn yet). */
export function nextPluginsStep(view, name) {
    if (view.kind === 'page') {
        if (name !== null && view.title === name) return { step: 'done' };
        return { step: 'back' };
    }
    if (view.kind === 'none') return { step: 'wait' };
    if (name === null) return { step: 'done' };
    const exact = view.names.indexOf(name);
    const index = exact >= 0 ? exact : view.names.findIndex(n => n.includes(name));
    return index < 0 ? { step: 'wait' } : { step: 'row', index };
}

const PLUGINS_STEP_TIMEOUT_MS = 30_000;
const PLUGINS_POLL_MS = 100;

/** Walks Settings → Plugins to plugin `name`'s page, or to the list when `name` is null, whichever
 * of the two the playing game's own page opening by itself leaves it at. Says what it saw if it
 * never gets there. */
async function walkPlugins(page, name) {
    await openSettingsPage(page, 'plugins');
    const source = `(${readPluginsView.toString()})(document)`;
    let view = { kind: 'none' };
    let tappedRow = false;
    for (let waited = 0; waited <= PLUGINS_STEP_TIMEOUT_MS; waited += PLUGINS_POLL_MS) {
        view = await page.evaluate(source);
        const next = nextPluginsStep(view, name);
        if (next.step === 'done') return;
        if (next.step === 'back') {
            tappedRow = false;
            await page.locator('.settings-crumbs a', { hasText: 'Plugins' }).first().click();
        } else if (next.step === 'row' && !tappedRow) {
            tappedRow = true;
            await page.locator('a.plugin-row').nth(next.index).click();
        }
        await page.waitForTimeout(PLUGINS_POLL_MS);
    }
    throw new Error(
        `Settings → Plugins never showed ${name ?? 'its list'}; it showed ${JSON.stringify(view)}`,
    );
}

/** Settings → Plugins at its list: the playing game's plugin opens by itself on arriving
 * (SETTINGS-323), so the list is one crumb back. */
export async function openPluginsList(page) {
    await walkPlugins(page, null);
    await page.locator('a.plugin-row').first().waitFor({ timeout: 5000 });
}

/** The page of the installed plugin called `name` (`.plugin-page`), opened from its row in
 * Settings → Plugins, where the old card used to be (SETTINGS-310, 313). */
export async function openPluginPage(page, name) {
    await walkPlugins(page, name);
    const view = page.locator('.plugin-page');
    await view.waitFor({ timeout: 5000 });
    return view;
}

/* How long the whole opening has: the wait for the tab to be live, the click and the wait for it to
 * take, one deadline for all of it, in monotonic time. Generous, since a loaded machine runs a
 * browser slowly (SHELL-42, DEMO-64): at a fiftieth of its speed (ui-slowed-tabs) the app took longer than 30 s to be
 * ready, and a click then reached a tab with no handler. */
const TAB_OPEN_TIMEOUT_MS = 90_000;

/** What the page shows of its tabs, read in the browser for the tab `id`: the tab marked current,
 * every tab rendered, whether this one is rendered and live (not `aria-disabled`, SHELL-23, 24),
 * and whether a "loading the pack" notice is still up (PackPending, SHELL-30). */
const readTabState = id => {
    const tab = document.querySelector(`[data-panel-tab="${id}"]`);
    return {
        current:
            document
                .querySelector('[data-panel-tab][aria-current="page"]')
                ?.getAttribute('data-panel-tab') ?? null,
        tabs: [...document.querySelectorAll('[data-panel-tab]')].map(e =>
            e.getAttribute('data-panel-tab'),
        ),
        enabled: tab !== null && tab.getAttribute('aria-disabled') !== 'true',
        packPending: document.querySelector('.pack-pending') !== null,
    };
};

/** The words for a tab that didn't open: which tab is current instead, which are shown (usePanelNav
 * moves to the first one when the open tab leaves the list as the pack arrives), whether the tab
 * was live and whether the pack had loaded (no pending notice; a Map in front shows none, so "yes"
 * there is only likely). */
export function tabFailureMessage(label, state) {
    const current = state.current ?? 'none';
    const shown = state.tabs.length > 0 ? state.tabs.join(', ') : 'none';
    const loaded = state.packPending ? 'no' : 'yes';
    const live = state.enabled ? 'yes' : 'no';
    return `${label} tab didn't open (current tab: ${current}; tabs shown: ${shown}; tab live: ${live}; pack loaded: ${loaded})`;
}

/** The same for a tab that was never live, so never clicked (DEMO-64). */
export function tabNeverEnabledMessage(label, state) {
    const shown = state.tabs.length > 0 ? state.tabs.join(', ') : 'none';
    return `${label} tab never became enabled (current tab: ${state.current ?? 'none'}; tabs shown: ${shown}; pack loaded: ${state.packPending ? 'no' : 'yes'})`;
}

/** The same for a tab that was live but not clicked because its panel's pack never loaded. */
export function tabPackNeverLoadedMessage(label, state) {
    const shown = state.tabs.length > 0 ? state.tabs.join(', ') : 'none';
    return `${label} tab was live but not clicked: the pack never loaded (current tab: ${state.current ?? 'none'}; tabs shown: ${shown})`;
}

/* The panels that show a "loading the pack" notice while it loads (PackPending, SHELL-30): only
 * their tabs wait for the pack. Map and Chat need none, and a click on them is made at once. */
const NEEDS_PACK = new Set(['inventory', 'missions', 'reference']);

/* How often the page is read while waiting. */
const TAB_POLL_MS = 200;

/* How long one click has to take before it's judged lost and made again, when the tab is live
 * and not current. Only a pacing between tries: the deadline, shared by all of them, ends it. */
const CLICK_RETRY_MS = 4_000;

/** Opens a panel by the app's name for it, and waits until that tab is the current one (the app
 * marks it aria-current="page"): a click that returned at once let a check measure the Map
 * where Inventory should have been (#169, SHELL-42).
 *
 * It waits for what the click needs, not for a time (DEMO-64, #562): a tab not yet live
 * (`aria-disabled`, no handler: SHELL-23, 24) swallows a click, so nothing is clicked until the tab
 * is rendered and live and the pack has loaded; it is then clicked once. A click can still be lost
 * (a bar redrawn between the press and the release): only when the tab is seen live again, not
 * current, and `retryMs` has passed since the click, is it clicked again, each said on the console.
 * `timeoutMs` is the one deadline, measured with `now` (monotonic, `performance.now`); `sleep` and
 * `pollMs` pace the reads. The app has no path of its own that leaves a chosen tab for the Map
 * (#562). */
export async function openPanel(page, label, options = {}) {
    const timeoutMs = options.timeoutMs ?? TAB_OPEN_TIMEOUT_MS;
    const retryMs = options.retryMs ?? CLICK_RETRY_MS;
    const pollMs = options.pollMs ?? TAB_POLL_MS;
    const now = options.now ?? (() => performance.now());
    const sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
    const id = idOf(label);
    const deadline = now() + timeoutMs;
    const remaining = () => Math.max(1, deadline - now());
    const tries = { clicks: 0, at: 0 };
    try {
        for (;;) {
            const state = await page.evaluate(readTabState, id);
            if (tries.clicks > 0 && state.current === id) return;
            if (clickDue(state, id, tries, now() - tries.at >= retryMs))
                await clickTab(page, { label, id }, tries, { timeout: remaining(), now });
            if (now() >= deadline) throw timeoutError(timeoutMs);
            await sleep(Math.min(pollMs, remaining()));
        }
    } catch (cause) {
        /* only a timeout means the tab didn't open; anything else (a closed page, a bad selector)
         * is not that story and goes up unchanged */
        if (!isTimeout(cause)) throw cause;
        throw new Error(await failureMessage(page, label, id, tries.clicks), { cause });
    }
}

/* the tab is live and, for a panel that needs it, the pack loaded, and it has not been clicked or `due` has passed since */
const clickDue = (state, id, tries, due) =>
    state.enabled && !(NEEDS_PACK.has(id) && state.packPending) && (tries.clicks === 0 || due);

async function clickTab(page, tab, tries, { timeout, now }) {
    const { label, id } = tab;
    if (tries.clicks > 0)
        console.warn(`  ${label} click didn't take (try ${tries.clicks}); clicking again`);
    await page.click(`[data-panel-tab="${id}"]`, { timeout });
    tries.clicks++;
    tries.at = now();
}

const timeoutError = timeoutMs =>
    Object.assign(new Error(`Timeout ${timeoutMs}ms exceeded`), { name: 'TimeoutError' });

/* the words for a tab that didn't open: never live (so never clicked) or live and not current */
async function failureMessage(page, label, id, clicks) {
    try {
        const last = await page.evaluate(readTabState, id);
        if (clicks > 0) return tabFailureMessage(label, last);
        if (!last.enabled) return tabNeverEnabledMessage(label, last);
        return NEEDS_PACK.has(id) && last.packPending
            ? tabPackNeverLoadedMessage(label, last)
            : tabFailureMessage(label, last);
    } catch {
        /* the page is gone too: the short message stands */
        return `${label} tab didn't open`;
    }
}

const isTimeout = cause =>
    cause instanceof Error && (cause.name === 'TimeoutError' || cause.message.includes('Timeout'));

/** Opens everything folded on the page shown: the sections, and the cards under a manual's pad. */
export async function openFolds(page) {
    const closed = page.locator(
        '.ref-acc-head[aria-expanded="false"]:visible, .ctl-card:not([open]) > summary:visible',
    );
    for (let guard = 0; guard < 60 && (await closed.count()) > 0; guard++)
        await closed.first().click();
}

/*
 * Runs `visit` on each of the open page's sub-tabs (Missions' Main and Side Quests, the pages of a
 * Ref that is a manual), with the tab's name, or once with null when it has none. Whichever an earlier check left picked hides
 * the others: Main Quests' Next box went unmeasured until 2026-12-09, and an empty objectives
 * line on the gold until 2026-12-10.
 */
export async function forEachSubtab(page, visit) {
    const tabs = page.locator(
        ':is(main, .fm-main) :is(.inv-subtab:not(:disabled), .ref-bar-entry):visible',
    );
    const names = await tabs.allTextContents();
    if (names.length === 0) return visit(null);
    for (const [i, name] of names.entries()) {
        await tabs.nth(i).click();
        await page.waitForTimeout(250);
        await visit(name.trim());
    }
}

/** Sets the running game's spoiler level in Settings → Spoilers (SPOILERS-01), by its value. */
export async function setSpoilerLevel(page, level) {
    await openSettingsPage(page, 'spoilers');
    await page.locator(`.choice-rows input[type="radio"][value="${level}"]`).check();
    await page.waitForTimeout(200);
}
