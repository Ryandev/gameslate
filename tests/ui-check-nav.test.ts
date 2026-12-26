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
    const clickOptions: unknown[] = [];
    const waits: string[] = [];
    return {
        clicks,
        clickOptions,
        waits,
        click(selector: string, options?: { timeout: number }) {
            clicks.push(selector);
            clickOptions.push(options);
            clickedAt = Date.now();
            return Promise.resolve();
        },
        evaluate: () => Promise.resolve(state),
        async waitForSelector(selector: string, options: { timeout: number }) {
            waits.push(selector);
            const start = Date.now();
            while (Date.now() - start < options.timeout) {
                if (
                    opensAfterMs !== null &&
                    clickedAt !== null &&
                    Date.now() - clickedAt >= opensAfterMs &&
                    selector === `${clicks[0]}[aria-current="page"]`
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
        /* the budget left after the click is what the wait is given (49 ms on a loaded runner), so
         * the number isn't asserted, only that the cause is the wait's timeout */
        expect((err.cause as Error).message).toMatch(/^Timeout \d+ms exceeded$/);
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

    it('SHELL-42: the wait is for the clicked tab, current (the id is in the selector)', async () => {
        const page = fakePage(0);
        await openPanel(page, 'Inventory', { timeoutMs: 500 });
        expect(page.waits).toEqual(['[data-panel-tab="inventory"][aria-current="page"]']);
        /* mutation proof: a selector without the id never matches the fake's exact one */
        const bare = fakePage(0);
        const wait = bare.waitForSelector.bind(bare);
        bare.waitForSelector = (_selector: string, options: { timeout: number }) =>
            wait('[data-panel-tab][aria-current="page"]', options);
        await expect(openPanel(bare, 'Inventory', { timeoutMs: 50 })).rejects.toThrow(
            "Inventory tab didn't open",
        );
    });

    it("SHELL-42: the click shares the wait's deadline", async () => {
        const page = fakePage(0);
        await openPanel(page, 'Map', { timeoutMs: 400 });
        const { timeout } = page.clickOptions[0] as { timeout: number };
        expect(timeout).toBeGreaterThan(0);
        expect(timeout).toBeLessThanOrEqual(400);

        /* a click that waits for an unrendered tab until its timeout fails within timeoutMs in all */
        const slow = fakePage(null);
        slow.click = async (_selector: string, options?: { timeout: number }) => {
            await new Promise(resolve => setTimeout(resolve, options?.timeout));
            throw Object.assign(new Error('locator.click: Timeout exceeded'), {
                name: 'TimeoutError',
            });
        };
        const start = Date.now();
        const err = await failure(openPanel(slow, 'Inventory', { timeoutMs: 200 }));
        expect(Date.now() - start).toBeLessThan(380);
        expect(err.message).toContain("Inventory tab didn't open");
    });

    it('SHELL-42: only a timeout means the tab did not open; other errors go up unchanged', async () => {
        const closed = new Error('Target page, context or browser has been closed');
        const page = fakePage(0);
        page.click = () => Promise.reject(closed);
        expect(await failure(openPanel(page, 'Inventory', { timeoutMs: 50 }))).toBe(closed);

        const gone = fakePage(0);
        gone.waitForSelector = () => Promise.reject(closed);
        expect(await failure(openPanel(gone, 'Inventory', { timeoutMs: 50 }))).toBe(closed);

        const named = fakePage(0);
        const timeout = Object.assign(new Error('waiting failed'), { name: 'TimeoutError' });
        named.waitForSelector = () => Promise.reject(timeout);
        const err = await failure(openPanel(named, 'Inventory', { timeoutMs: 50 }));
        expect(err.message).toContain("Inventory tab didn't open");
        expect(err.cause).toBe(timeout);
    });

    it('SHELL-42: a click lost to a redraw or a tab not yet live is made again, within the deadline', async () => {
        /* the first click lands on a bar redrawn or not yet live and takes no effect; the second takes */
        const page = fakePage(0);
        const take = page.click.bind(page);
        const wait = page.waitForSelector.bind(page);
        let tries = 0;
        page.click = (selector: string, options?: { timeout: number }) => {
            tries++;
            return tries === 1 ? Promise.resolve() : take(selector, options);
        };
        page.waitForSelector = (selector: string, options: { timeout: number }) =>
            tries === 1
                ? new Promise<void>((_, reject) =>
                      setTimeout(
                          () => reject(new Error(`Timeout ${options.timeout}ms exceeded`)),
                          options.timeout,
                      ),
                  )
                : wait(selector, options);
        await expect(
            openPanel(page, 'Inventory', { timeoutMs: 2000, retryMs: 30 }),
        ).resolves.toBeUndefined();
        expect(tries).toBe(2);
    });

    it('SHELL-42: clicks that never take stop at the one deadline, not at every try', async () => {
        const page = fakePage(null);
        const start = Date.now();
        const err = await failure(openPanel(page, 'Inventory', { timeoutMs: 300, retryMs: 50 }));
        expect(Date.now() - start).toBeLessThan(600);
        expect(page.clicks.length).toBeGreaterThan(1);
        expect(err.message).toContain("Inventory tab didn't open");
    });
});
