import { describe, expect, it } from 'vitest';
import type { TabState } from '../tools/ui-check-nav.mjs';
import {
    openPanel,
    openPluginPage,
    openPluginsList,
    nextPluginsStep,
    pickSubtab,
    SETTINGS_PAGE_IDS,
} from '../tools/ui-check-nav.mjs';
import { SETTINGS_PAGES } from '../packages/web/src/settings/settings-route.js';

/*
 * A page on a virtual clock (`now`, `sleep`: no real waiting), whose tab for `id`:
 * - is not live until `enabledAt`, and the pack not loaded until `packAt`;
 * - when clicked while live, becomes current `opensAfter` later, unless that click is one of the
 *   first `lose` live clicks (swallowed: a bar redrawn under it);
 * - a click while not live changes nothing (no handler: SHELL-24).
 */
function fakePage(
    o: {
        id?: string;
        enabledAt?: number | null;
        packAt?: number;
        opensAfter?: number;
        lose?: number;
        otherTabs?: string[];
        disabledAgain?: [number, number];
    } = {},
) {
    const id = o.id ?? 'inventory';
    const enabledAt = o.enabledAt === undefined ? 0 : o.enabledAt;
    const clock = { t: 0 };
    let liveClicks = 0;
    let openAt: number | null = null;
    const clicks: Array<{ at: number; live: boolean }> = [];
    const live = () =>
        enabledAt !== null &&
        clock.t >= enabledAt &&
        !(o.disabledAgain && clock.t >= o.disabledAgain[0] && clock.t < o.disabledAgain[1]);
    const state = (): TabState => ({
        current: openAt !== null && clock.t >= openAt ? id : 'map',
        tabs: ['map', ...(o.otherTabs ?? ['inventory', 'reference'])],
        enabled: live(),
        packPending: clock.t < (o.packAt ?? 0),
    });
    return {
        clock,
        clicks,
        now: () => clock.t,
        sleep: (ms: number) => {
            clock.t += ms;
            return Promise.resolve();
        },
        click(selector: string, options?: { timeout: number }) {
            expect(selector).toBe(`[data-panel-tab="${id}"]`);
            expect(options?.timeout).toBeGreaterThan(0);
            const isLive = live();
            clicks.push({ at: clock.t, live: isLive });
            if (isLive) {
                liveClicks++;
                if (liveClicks > (o.lose ?? 0)) openAt = clock.t + (o.opensAfter ?? 0);
            }
            return Promise.resolve();
        },
        evaluate: (_fn: unknown, _id: string) => Promise.resolve(state()),
    };
}

const quick = { timeoutMs: 60_000, retryMs: 4_000, pollMs: 100 };
const run = (page: ReturnType<typeof fakePage>, label = 'Inventory', extra = {}) =>
    openPanel(page, label, { ...quick, now: page.now, sleep: page.sleep, ...extra });

/* the error a promise rejects with */
async function failure(promise: Promise<unknown>): Promise<Error> {
    try {
        await promise;
    } catch (e) {
        return e as Error;
    }
    throw new Error('expected a rejection');
}

describe('openPanel waits for what the click needs (DEMO-64)', () => {
    it('DEMO-64: a tab disabled for a while, then live and current after a late render, passes with one click', async () => {
        const page = fakePage({ enabledAt: 12_000, opensAfter: 3_000 });
        await expect(run(page)).resolves.toBeUndefined();
        expect(page.clicks).toHaveLength(1);
        /* not clicked while it was disabled, where the app swallows the click */
        expect(page.clicks[0]?.live).toBe(true);
        expect(page.clicks[0]?.at).toBeGreaterThanOrEqual(12_000);
    });

    it('DEMO-64: the pack still loading holds the click back too', async () => {
        const page = fakePage({ packAt: 8_000 });
        await run(page);
        expect(page.clicks).toHaveLength(1);
        expect(page.clicks[0]?.at).toBeGreaterThanOrEqual(8_000);
    });

    it('DEMO-64: a click swallowed once, the tab live and not current, is made again and then takes', async () => {
        const page = fakePage({ lose: 1 });
        await run(page);
        expect(page.clicks).toHaveLength(2);
        expect(page.clicks.every(c => c.live)).toBe(true);
        /* paced by retryMs, not clicked on every read */
        expect((page.clicks[1]?.at ?? 0) - (page.clicks[0]?.at ?? 0)).toBeGreaterThanOrEqual(4_000);
    });

    it('DEMO-64: a tab that goes disabled after a lost click is not clicked until it is live again', async () => {
        const page = fakePage({ lose: 1, disabledAgain: [100, 9_000] });
        await run(page);
        expect(page.clicks).toHaveLength(2);
        expect(page.clicks.every(c => c.live)).toBe(true);
        expect(page.clicks[1]?.at).toBeGreaterThanOrEqual(9_000);
    });

    it('DEMO-64: a tab that is never enabled fails, saying so with the state, and was never clicked', async () => {
        const page = fakePage({ enabledAt: null, packAt: 1 });
        const err = await failure(run(page, 'Inventory', { timeoutMs: 5_000 }));
        expect(err.message).toBe(
            'Inventory tab never became enabled (current tab: map; tabs shown: map, inventory, reference; pack loaded: yes)',
        );
        expect(page.clicks).toEqual([]);
        expect(page.clock.t).toBeLessThanOrEqual(5_200);
    });

    it('DEMO-64: the deadline is monotonic time, one for the waits and the clicks together', async () => {
        const page = fakePage({ enabledAt: 4_000, lose: 99 });
        const err = await failure(run(page, 'Inventory', { timeoutMs: 20_000 }));
        expect(err.message).toContain("Inventory tab didn't open");
        expect(page.clock.t).toBeLessThanOrEqual(20_200);
        /* clicked at 4 s, then every retryMs while live: 5 tries in 20 s, not one a read */
        expect(page.clicks.length).toBeGreaterThan(2);
        expect(page.clicks.length).toBeLessThanOrEqual(5);
    });
});

describe('openPanel', () => {
    it('SHELL-42: a tab that is live but never opens throws, naming the tab, the tabs and the pack', async () => {
        const page = fakePage({ lose: 99, packAt: 0 });
        const err = await failure(run(page, 'Inventory', { timeoutMs: 6_000 }));
        expect(err.message).toBe(
            "Inventory tab didn't open (current tab: map; tabs shown: map, inventory, reference; tab live: yes; pack loaded: yes)",
        );
        expect((err.cause as Error).message).toMatch(/^Timeout \d+ms exceeded$/);
    });

    it('DEMO-64: a tab that is live while the pack never loads says the pack, not the tab', async () => {
        const page = fakePage({ packAt: 1e9 });
        const err = await failure(run(page, 'Inventory', { timeoutMs: 1_000 }));
        expect(err.message).toBe(
            'Inventory tab was live but not clicked: the pack never loaded (current tab: map; tabs shown: map, inventory, reference)',
        );
        expect(page.clicks).toEqual([]);
    });

    it.each([
        ['Inventory', 'inventory', true],
        ['Missions', 'missions', true],
        ['Ref', 'reference', true],
        ['Map', 'map', false],
        ['Chat', 'chat', false],
    ])('DEMO-64: %s waits for the pack: %s', async (label, id, needsPack) => {
        const page = fakePage({ id, packAt: 8_000, otherTabs: [id] });
        await run(page, label);
        expect(page.clicks).toHaveLength(1);
        /* the panels that show a pending notice wait for the pack; a tab that needs none is
         * clicked as soon as it is live */
        expect(page.clicks[0]?.at !== undefined && page.clicks[0].at >= 8_000).toBe(needsPack);
    });

    it('SHELL-42: the wait is for the clicked tab, current (its id is in what is read)', async () => {
        const page = fakePage({ id: 'reference' });
        await run(page, 'Ref');
        expect(page.clicks).toHaveLength(1);
        /* another tab being current is not this tab opening */
        const other = fakePage({ id: 'inventory', lose: 99 });
        other.evaluate = () =>
            Promise.resolve({
                current: 'reference',
                tabs: ['reference', 'inventory'],
                enabled: true,
                packPending: false,
            });
        await expect(run(other, 'Inventory', { timeoutMs: 1_000 })).rejects.toThrow(
            "Inventory tab didn't open",
        );
    });

    it('SHELL-42: only a timeout means the tab did not open; other errors go up unchanged', async () => {
        const closed = new Error('Target page, context or browser has been closed');
        const page = fakePage();
        page.click = () => Promise.reject(closed);
        expect(await failure(run(page))).toBe(closed);

        const gone = fakePage();
        gone.evaluate = () => Promise.reject(closed);
        expect(await failure(run(gone))).toBe(closed);

        const named = fakePage({ lose: 99 });
        const timeout = Object.assign(new Error('waiting failed'), { name: 'TimeoutError' });
        named.click = () => Promise.reject(timeout);
        const err = await failure(run(named));
        expect(err.message).toContain("Inventory tab didn't open");
        expect(err.cause).toBe(timeout);
    });

    it('SHELL-42: the click shares the one deadline (its own timeout is what is left)', async () => {
        const page = fakePage({ enabledAt: 10_000 });
        const seen: number[] = [];
        const click = page.click.bind(page);
        page.click = (selector: string, options?: { timeout: number }) => {
            seen.push(options?.timeout ?? 0);
            return click(selector, options);
        };
        await run(page, 'Inventory', { timeoutMs: 30_000 });
        expect(seen[0]).toBeLessThanOrEqual(20_000);
        expect(seen[0]).toBeGreaterThan(0);
    });

    it('SHELL-42: with no clock or sleep given, a tab live after 40 real ms is waited for and clicked once', async () => {
        const page = fakePage({ opensAfter: 0 });
        const born = Date.now();
        const read = page.evaluate.bind(page);
        page.evaluate = async (fn: unknown, id: string) => ({
            ...(await read(fn, id)),
            enabled: Date.now() - born >= 40,
        });
        await openPanel(page, 'Inventory', { timeoutMs: 2_000, pollMs: 5 });
        expect(page.clicks).toHaveLength(1);
        expect(Date.now() - born).toBeGreaterThanOrEqual(40);
    });
});

describe('the Settings pages the checks open', () => {
    it("SETTINGS-158: the checks name the pages by the app's closed list, in its order", () => {
        expect(SETTINGS_PAGE_IDS).toEqual([...SETTINGS_PAGES]);
    });
});

type PluginsView =
    { kind: 'page'; title: string } | { kind: 'list'; names: string[] } | { kind: 'none' };

describe("a plugin's page the checks open (SETTINGS-310, 313, 323)", () => {
    /* a page whose Plugins area shows the views in turn (one per look), and that records every tap */
    function pluginsPage(views: PluginsView[]) {
        const log: string[] = [];
        let i = 0;
        const locator = (selector: string, o?: { hasText?: string }): unknown => {
            const self = {
                selector,
                first: () => self,
                count: () => Promise.resolve(0),
                nth: (n: number) => locator(`${selector}[${n}]`),
                click: () => Promise.resolve(void log.push(`click ${selector}${o?.hasText ?? ''}`)),
                waitFor: () => Promise.resolve(void log.push(`wait ${selector}`)),
            };
            return self;
        };
        const page = {
            locator,
            evaluate: () => Promise.resolve(views[Math.min(i++, views.length - 1)]),
            waitForTimeout: () => Promise.resolve(),
        };
        return { log, page };
    }
    const opened = [
        'click [data-panel-tab="settings"]',
        'click .settings-row[data-page="plugins"]',
        'wait .settings-card',
    ];

    it("taps the named plugin's row in the list and waits for its page", async () => {
        const { log, page } = pluginsPage([
            { kind: 'none' },
            { kind: 'list', names: ['Other', 'Blasphemous'] },
            { kind: 'page', title: 'Blasphemous' },
        ]);
        const view = await openPluginPage(page, 'Blasphemous');
        expect(log).toEqual([...opened, 'click a.plugin-row[1]', 'wait .plugin-page']);
        expect(view).toMatchObject({ selector: '.plugin-page' });
    });

    it("SETTINGS-323: with the playing game's plugin page already open, goes back to the list for the named one", async () => {
        const { log, page } = pluginsPage([
            { kind: 'page', title: 'Playing One' },
            { kind: 'list', names: ['Playing One', 'Blasphemous'] },
            { kind: 'page', title: 'Blasphemous' },
        ]);
        await openPluginPage(page, 'Blasphemous');
        expect(log.slice(opened.length)).toEqual([
            'click .settings-crumbs aPlugins',
            'click a.plugin-row[1]',
            'wait .plugin-page',
        ]);
    });

    it('is done at once when the named plugin page is the one that opened by itself', async () => {
        const { log, page } = pluginsPage([{ kind: 'page', title: 'Blasphemous' }]);
        await openPluginPage(page, 'Blasphemous');
        expect(log).toEqual([...opened, 'wait .plugin-page']);
    });

    it('opens the list from a page that opened by itself, and waits for a row', async () => {
        const { log, page } = pluginsPage([
            { kind: 'page', title: 'Blasphemous' },
            { kind: 'list', names: ['Blasphemous'] },
        ]);
        await openPluginsList(page);
        expect(log.slice(opened.length)).toEqual([
            'click .settings-crumbs aPlugins',
            'wait a.plugin-row',
        ]);
    });

    it('says what it saw when the plugin never shows', async () => {
        const { page } = pluginsPage([{ kind: 'list', names: ['Other'] }]);
        await expect(openPluginPage(page, 'Blasphemous')).rejects.toThrow(/"names":\["Other"\]/);
    });
});

describe('what the checks read of the Plugins area', () => {
    it('is a page, a list of row names, or nothing', () => {
        expect(nextPluginsStep({ kind: 'none' }, 'A')).toEqual({ step: 'wait' });
        expect(nextPluginsStep({ kind: 'page', title: 'A' }, null)).toEqual({ step: 'back' });
        expect(nextPluginsStep({ kind: 'list', names: ['A'] }, null)).toEqual({ step: 'done' });
        expect(nextPluginsStep({ kind: 'list', names: ['A', 'B Plugin'] }, 'B')).toEqual({
            step: 'row',
            index: 1,
        });
    });
});

describe('pressing a sub-tab', () => {
    /* a tab the app shows `after` readings later, or never */
    const fakeTab = (after: number, attribute: string, value: string) => {
        const said = new Map<string, string>();
        const el = { getAttribute: (name: string) => said.get(name) ?? null };
        let reads = 0;
        return {
            click: () => Promise.resolve(),
            textContent: () => Promise.resolve('Side Quests'),
            evaluate: (read: (el: { getAttribute(name: string): string | null }) => boolean) => {
                if (reads++ === after) said.set(attribute, value);
                return Promise.resolve(read(el));
            },
            reads: () => reads,
        };
    };

    it.each([
        ['a sub-tab', 'aria-selected', 'true'],
        ["a manual's page", 'aria-current', 'page'],
    ])('DEMO-74: %s is waited for until the app says it is the one shown', async (_what, a, v) => {
        const tab = fakeTab(4, a, v);
        await pickSubtab(tab);
        expect(tab.reads()).toBe(5);
    });

    it('DEMO-74: one whose page never comes fails by its name', async () => {
        await expect(pickSubtab(fakeTab(Infinity, 'aria-selected', 'true'))).rejects.toThrow(
            '"Side Quests" was pressed and its page never came',
        );
    });
});
