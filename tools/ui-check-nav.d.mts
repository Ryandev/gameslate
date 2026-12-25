/** The Playwright page calls `openPanel` makes (a fake page in tests/ui-check-nav.test.ts). */
export interface TabPage {
    click(selector: string): Promise<unknown>;
    waitForSelector(selector: string, options: { timeout: number }): Promise<unknown>;
    /** Reads the tabs' state in the browser, for the failure message. */
    evaluate(fn: () => TabState): Promise<TabState>;
}

export interface TabState {
    current: string | null;
    tabs: (string | null)[];
    packPending: boolean;
}

export function tabFailureMessage(label: string, state: TabState): string;

export function openPanel(
    page: TabPage,
    label: string,
    options?: { timeoutMs?: number },
): Promise<void>;

/** The Playwright page calls `dismissRebuildToast` and `openSettingsPage` make. */
export interface ToastLocator {
    first(): ToastLocator;
    click(): Promise<unknown>;
    waitFor(options: { state: 'visible' | 'detached'; timeout?: number }): Promise<unknown>;
}

export interface ToastPage {
    locator(selector: string): ToastLocator;
}

export function dismissRebuildToast(page: ToastPage): Promise<void>;
export function openSettingsPage(page: ToastPage): Promise<void>;
