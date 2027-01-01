// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { withChat } from '../tools/demo-ai.mjs';
import { panelTabs } from '../tools/ui-check-nav.mjs';

/*
 * A page on a virtual clock whose bar is the app's after a load: all five tabs greyed until the game is live
 * (SHELL-24), then the game's own, Ref once the pack has come and Chat with an AI set up. Each read runs
 * the tools' own function on this document.
 */
const LIVE_AFTER_MS = 3_000;
const PACK_AFTER_MS = 4_500;

function loadingPage(o: { liveAfter?: number } = {}) {
    const liveAfter = o.liveAfter ?? LIVE_AFTER_MS;
    const clock = { t: 0 };
    let loadedAt = 0;
    let aiSetUp = false;
    let current = 'map';
    const draw = () => {
        const age = clock.t - loadedAt;
        const live = age >= liveAfter;
        const own = ['map', 'inventory', 'missions'];
        if (!live || age >= PACK_AFTER_MS) own.push('reference');
        if (!live || aiSetUp) own.push('chat');
        const tab = (id: string) =>
            `<button data-panel-tab="${id}" ${live ? '' : 'aria-disabled="true"'} ${live && id === current ? 'aria-current="page"' : ''}></button>`;
        document.body.innerHTML = `${own.map(tab).join('')}<button data-panel-tab="settings"></button>`;
    };
    const reload = () => {
        /* the page reads its settings as it loads, never after */
        aiSetUp = localStorage.getItem('mabel.llmSettings') !== null;
        loadedAt = clock.t;
        return Promise.resolve();
    };
    return {
        waiting: {
            now: () => clock.t,
            sleep: (ms: number) => {
                clock.t += ms;
                return Promise.resolve();
            },
        },
        reload,
        route: () => Promise.resolve(),
        waitForTimeout: () => Promise.resolve(),
        click: (selector: string) => {
            current = /"(\w+)"/.exec(selector)?.[1] ?? '';
            return Promise.resolve();
        },
        evaluate: <A, R>(fn: (arg: A) => R, arg?: A): Promise<R> => {
            draw();
            return Promise.resolve(fn(arg as A));
        },
    };
}

const OWN_TABS = ['Map', 'Inventory', 'Missions', 'Ref'];

describe('the tabs a check lists (DEMO-81)', () => {
    beforeEach(() => localStorage.clear());

    it('DEMO-81: a bar still greyed after a load is not read for its tabs: Chat with no AI is on it', async () => {
        const page = loadingPage();
        expect(await panelTabs(page, page.waiting)).not.toContain('Chat');
        expect(page.waiting.now()).toBeGreaterThanOrEqual(LIVE_AFTER_MS);
    });

    it('DEMO-81: a bar that is never live fails, naming its tabs', async () => {
        const page = loadingPage({ liveAfter: Infinity });
        await expect(panelTabs(page, page.waiting)).rejects.toThrow(
            'no tab became live (tabs shown: map, inventory, missions, reference, chat)',
        );
    });

    it("DEMO-81: withChat hands the page on with the game's own tabs, Ref there and Chat gone", async () => {
        const page = loadingPage();
        /* as the demo does: the tabs are settled before the checks begin */
        await page.waiting.sleep(PACK_AFTER_MS);
        const failed: string[] = [];
        const inChat: string[][] = [];
        await withChat(
            page,
            {
                game: 'doom',
                expect: (_game, ok, message) => void (ok || failed.push(message)),
                waiting: page.waiting,
            },
            async () => inChat.push(await panelTabs(page, page.waiting)),
        );
        expect(failed).toEqual([]);
        expect(inChat).toEqual([[...OWN_TABS, 'Chat']]);
        expect(await panelTabs(page, page.waiting)).toEqual(OWN_TABS);
    });

    it('SETTINGS-867: an AI the page did not take is said, not passed on the greyed bar', async () => {
        const page = loadingPage();
        await page.waiting.sleep(PACK_AFTER_MS);
        const failed: string[] = [];
        const run = withChat(
            { ...page, reload: () => (localStorage.clear(), page.reload()) },
            {
                game: 'doom',
                expect: (_game, ok, message) => void (ok || failed.push(message)),
                waiting: page.waiting,
            },
            () => Promise.resolve(),
        );
        await expect(run).rejects.toThrow('Chat tab never became enabled');
        expect(failed).toEqual([
            "with an AI set up the bar's tabs were Map,Inventory,Missions,Ref, not Map,Inventory,Missions,Ref,Chat (SETTINGS-867)",
        ]);
    });
});
