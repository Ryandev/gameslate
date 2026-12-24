import { describe, expect, it } from 'vitest';
import type { TabState } from '../tools/ui-check-nav.mjs';
import { openPanel } from '../tools/ui-check-nav.mjs';

/* A page whose clicked tab becomes current after `opensAfterMs`, or never (null). */
function fakePage(
    opensAfterMs: number | null,
    state: TabState = {
        current: 'map',
        tabs: ['map', 'inventory', 'reference'],
        packPending: false,
    },
) {
    let clickedAt: number | null = null;
    const clicks: string[] = [];
    return {
        clicks,
        click(selector: string) {
            clicks.push(selector);
            clickedAt = Date.now();
            return Promise.resolve();
        },
        evaluate: () => Promise.resolve(state),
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

/* the error a promise rejects with */
async function failure(promise: Promise<unknown>): Promise<Error> {
    try {
        await promise;
    } catch (e) {
        return e as Error;
    }
    throw new Error('expected a rejection');
}

describe('openPanel', () => {
    it('SHELL-42: a tab that never opens throws, naming the tab', async () => {
        const page = fakePage(null);
        await expect(openPanel(page, 'Inventory', { timeoutMs: 100 })).rejects.toThrow(
            "Inventory tab didn't open",
        );
        expect(page.clicks).toEqual(['[data-panel-tab="inventory"]']);
    });

    it('SHELL-42: the failure names the current tab, the tabs shown and the pack', async () => {
        const page = fakePage(null, {
            current: 'map',
            tabs: ['map', 'reference'],
            packPending: true,
        });
        const err = await failure(openPanel(page, 'Inventory', { timeoutMs: 50 }));
        expect(err.message).toBe(
            "Inventory tab didn't open (current tab: map; tabs shown: map, reference; pack loaded: no)",
        );
        expect((err.cause as Error).message).toContain('Timeout 50ms');
        const none = await failure(
            openPanel(fakePage(null, { current: null, tabs: [], packPending: false }), 'Ref', {
                timeoutMs: 50,
            }),
        );
        expect(none.message).toContain('(current tab: none; tabs shown: none; pack loaded: yes)');
    });

    it('SHELL-42: a tab that opens late passes', async () => {
        const page = fakePage(150);
        await expect(openPanel(page, 'Ref', { timeoutMs: 2000 })).resolves.toBeUndefined();
    });
});
