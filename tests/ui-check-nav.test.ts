import { describe, expect, it } from 'vitest';
import { openPanel } from '../tools/ui-check-nav.mjs';

/* A page whose clicked tab becomes current after `opensAfterMs`, or never (null). */
function fakePage(opensAfterMs: number | null) {
    let clickedAt: number | null = null;
    const clicks: string[] = [];
    return {
        clicks,
        click(selector: string) {
            clicks.push(selector);
            clickedAt = Date.now();
            return Promise.resolve();
        },
        async waitForSelector(selector: string, options: { timeout: number }) {
            const start = Date.now();
            while (Date.now() - start < options.timeout) {
                if (
                    opensAfterMs !== null &&
                    clickedAt !== null &&
                    Date.now() - clickedAt >= opensAfterMs &&
                    selector.endsWith('[aria-current="page"]')
                ) {
                    return;
                }
                await new Promise(resolve => setTimeout(resolve, 5));
            }
            throw new Error(`Timeout ${options.timeout}ms exceeded`);
        },
    };
}

describe('openPanel', () => {
    it('SHELL-42: a tab that never opens throws, naming the tab', async () => {
        const page = fakePage(null);
        await expect(openPanel(page, 'Inventory', { timeoutMs: 100 })).rejects.toThrow(
            "Inventory tab didn't open",
        );
        expect(page.clicks).toEqual(['[data-panel-tab="inventory"]']);
    });

    it('SHELL-42: a tab that opens late passes', async () => {
        const page = fakePage(150);
        await expect(openPanel(page, 'Ref', { timeoutMs: 2000 })).resolves.toBeUndefined();
    });
});
