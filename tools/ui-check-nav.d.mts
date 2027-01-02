import type { PanelId } from '../packages/web/src/settings/appConfig.js';
/** The app's own tab names, by panel id. */
export const PANEL_LABEL: Record<PanelId, string>;
/** The Playwright page calls `openPanel` makes (a fake page in tests/ui-check-nav.test.ts). */
export interface TabPage {
    click(selector: string, options?: { timeout: number }): Promise<unknown>;
    /** Reads the tabs' state in the browser, for the tab `id`. */
    evaluate(fn: (id: string) => TabState, id: string): Promise<TabState>;
}

export interface TabState {
    current: string | null;
    tabs: (string | null)[];
    /** the tab asked for is rendered and not `aria-disabled` */
    enabled: boolean;
    packPending: boolean;
}

export function tabFailureMessage(label: string, state: TabState): string;
export function tabNeverEnabledMessage(label: string, state: TabState): string;
export function tabPackNeverLoadedMessage(label: string, state: TabState): string;

/** How a wait for the tabs is paced; a test gives a clock of its own. */
export interface Waiting {
    timeoutMs?: number;
    pollMs?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<unknown>;
}

/** What reading the bar's tabs asks of a page. */
export interface BarPage {
    evaluate(fn: () => { ids: string[]; live: boolean }): Promise<{ ids: string[]; live: boolean }>;
}

/** The panels on offer by the app's names, once the bar is live. */
export function panelTabs(page: BarPage, options?: Waiting): Promise<string[]>;

/** The tabs once they are `want`, or what they still were when the wait ran out. */
export function tabsWhenSettled(
    page: BarPage,
    want: readonly string[],
    options?: Waiting,
): Promise<string[]>;

export function openPanel(
    page: TabPage,
    label: string,
    options?: Waiting & { retryMs?: number },
): Promise<void>;

/** Settings' pages as the app's closed list names them. */
export const SETTINGS_PAGE_IDS: readonly string[];

/** Opens Settings' page `id` from wherever Settings is; returns the page's card. */
export function openSettingsPage(
    page: unknown,
    id: string,
): Promise<{ locator(selector: string): unknown; getByRole(role: string, o?: object): unknown }>;

/** Presses a sub-tab and waits until the app says it is the one shown; fails by its name if never. */
export function pickSubtab(tab: {
    click(): Promise<void>;
    evaluate(
        read: (el: { getAttribute(name: string): string | null }) => boolean,
    ): Promise<boolean>;
    textContent(): Promise<string | null>;
}): Promise<void>;

/** Opens the page of the installed plugin called `name` from Settings → Plugins; the plugin's page. */
export function openPluginPage(
    page: unknown,
    name: string,
): Promise<{ locator(selector: string): unknown; getByRole(role: string, o?: object): unknown }>;

/** Opens Settings → Plugins at its list of plugin rows. */
export function openPluginsList(page: unknown): Promise<void>;

export type PluginsView =
    { kind: 'page'; title: string } | { kind: 'list'; names: string[] } | { kind: 'none' };

/** What Settings → Plugins shows in `doc`: a plugin's page, the list's row names, or neither yet. */
export function readPluginsView(doc: ParentNode): PluginsView;

/** The next step towards plugin `name`'s page (or, with null, the list). */
export function nextPluginsStep(
    view: PluginsView,
    name: string | null,
): { step: 'done' | 'back' | 'wait' } | { step: 'row'; index: number };
