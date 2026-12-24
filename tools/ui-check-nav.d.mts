/** The two Playwright page calls `openPanel` makes (a fake page in tests/ui-check-nav.test.ts). */
export interface TabPage {
    click(selector: string): Promise<unknown>;
    waitForSelector(selector: string, options: { timeout: number }): Promise<unknown>;
}

export function openPanel(
    page: TabPage,
    label: string,
    options?: { timeoutMs?: number },
): Promise<void>;
