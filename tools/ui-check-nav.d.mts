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

export function openPanel(
    page: TabPage,
    label: string,
    options?: {
        timeoutMs?: number;
        retryMs?: number;
        pollMs?: number;
        now?: () => number;
        sleep?: (ms: number) => Promise<unknown>;
    },
): Promise<void>;

/** Settings' pages as the app's closed list names them. */
export const SETTINGS_PAGE_IDS: readonly string[];

/** Opens Settings' page `id` from wherever Settings is; returns the page's card. */
export function openSettingsPage(
    page: unknown,
    id: string,
): Promise<{ locator(selector: string): unknown; getByRole(role: string, o?: object): unknown }>;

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
