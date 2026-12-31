import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keptDraft } from '../chat/draftKept.js';
import { useReloadHold } from '../session/reloadHold.js';
import { render } from '../testing/render.js';
import type { Guide } from './guides.js';

/* GUIDES-20 to GUIDES-22: a guide whose site the page's policy doesn't allow yet. The PC is made up:
 * each mount is one page load, served the origins the PC allows at that moment. */

const reload = vi.hoisted(() => ({ count: 0 }));
vi.mock('../connection/reload-document.js', () => ({
    reloadDocument: () => {
        reload.count++;
    },
}));
const { GuideAddSlot, GuideInFront } = await import('./GuideSlots.js');
const { useGuideTabs } = await import('./useGuideTabs.js');

const SITE = 'https://new.example.org';
const guideAt = (id: string, over: Partial<Guide> = {}): Guide => ({
    id,
    name: id,
    url: `${SITE}/${id}`,
    frame: 'allowed',
    icon: false,
    ...over,
});

/** The PC: `allowed` is what its list says the page may frame, whatever is saved. */
function pcWith(next: Guide | null) {
    const pc = {
        guides: [] as Guide[],
        allowed: [] as string[],
        /** the PC is still asking the site: a save is answered when this is let go */
        asking: Promise.resolve(),
    };
    const reply = (body: unknown, status = 200) =>
        Promise.resolve(new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
        const now = () => ({ guides: { oot: pc.guides }, frameOrigins: pc.allowed });
        if (init?.method !== 'POST') return reply(now());
        return pc.asking.then(() => {
            if (next === null) return reply({ error: 'that isn’t a web address' }, 400);
            pc.guides = [...pc.guides, next];
            return reply({ guide: next, ...now(), frameOrigins: [SITE] });
        });
    });
    return pc;
}

/* as a browser does: React hears a value set through the element's own setter */
const typeInto = (input: HTMLInputElement, value: string) =>
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
            input,
            value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });

const flush = () => act(() => new Promise<void>(done => setTimeout(done, 0)));

async function load(held = false, draft = '') {
    function Shell() {
        const tabs = useGuideTabs('oot', 0, draft);
        useReloadHold(held);
        return (
            <>
                <button type="button" onClick={() => tabs.setAdding(true)}>
                    plus
                </button>
                {tabs.guides.map(g => (
                    <button key={g.id} type="button" onClick={() => tabs.openGuide(g.id)}>
                        {`tab ${g.id}`}
                    </button>
                ))}
                <GuideInFront guides={tabs} />
                <GuideAddSlot guides={tabs} gameTitle="The Game" />
            </>
        );
    }
    const r = render(<Shell />);
    await flush();
    const add = async () => {
        r.click(r.button('plus'));
        const input = r.container.querySelector<HTMLInputElement>('input[type="url"]');
        if (input === null) throw new Error('no add box');
        typeInto(input, `${SITE}/x`);
        act(() => {
            const form = r.container.querySelector('form.guide-add');
            form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
        await flush();
    };
    return {
        r,
        add,
        address: () => r.container.querySelector<HTMLInputElement>('input[type="url"]'),
        inFront: () =>
            r.container.querySelector('[data-guide-page]')?.getAttribute('data-guide-page') ?? null,
        framed: () => r.container.querySelector('iframe') !== null,
        note: () => r.container.querySelector('.guide-refused')?.textContent ?? '',
    };
}

beforeEach(() => {
    reload.count = 0;
    sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('a guide added on this screen', () => {
    it('GUIDES-20: loads Mabel once by itself, and the page it loads is that guide, in its frame', async () => {
        const pc = pcWith(guideAt('g1'));
        const before = await load();
        await before.add();
        expect(reload.count).toBe(1);
        before.r.unmount();
        pc.allowed = [SITE];
        const after = await load();
        expect(after.inFront()).toBe('g1');
        expect(after.framed()).toBe(true);
        expect(reload.count).toBe(1);
    });

    it('GUIDES-20: remembers the id alone, for that one load', async () => {
        const pc = pcWith(guideAt('g1'));
        const before = await load();
        await before.add();
        expect(Object.values({ ...sessionStorage })).toEqual(['g1']);
        before.r.unmount();
        pc.allowed = [SITE];
        const after = await load();
        expect(sessionStorage).toHaveLength(0);
        after.r.unmount();
        expect((await load()).inFront()).toBeNull();
    });

    it('GUIDES-20: a guide of a site already allowed is framed with no load', async () => {
        const pc = pcWith(guideAt('g2'));
        pc.guides = [guideAt('g1')];
        pc.allowed = [SITE];
        const page = await load();
        await page.add();
        expect(page.inFront()).toBe('g2');
        expect(page.framed()).toBe(true);
        expect(reload.count).toBe(0);
        expect(sessionStorage).toHaveLength(0);
    });

    it('GUIDES-20: an add the PC refuses loads nothing and remembers nothing', async () => {
        pcWith(null);
        const page = await load();
        await page.add();
        expect(page.r.text()).toContain('that isn’t a web address');
        expect(reload.count).toBe(0);
        expect(sessionStorage).toHaveLength(0);
    });

    it('GUIDES-20: a site that refuses to be shown loads nothing, and has its own note', async () => {
        pcWith(guideAt('g1', { frame: 'refused' }));
        const page = await load();
        await page.add();
        expect(page.note()).toContain('doesn’t let other apps show it');
        expect(reload.count).toBe(0);
    });

    it('GUIDES-20: with something half done it waits for the player’s press', async () => {
        pcWith(guideAt('g1'));
        const page = await load(true);
        await page.add();
        expect(reload.count).toBe(0);
        page.r.click(page.r.button('Show it here'));
        expect(reload.count).toBe(1);
    });

    it('GUIDES-21: still not allowed after its load, it says so with a button and never loads again by itself', async () => {
        pcWith(guideAt('g1'));
        const before = await load();
        await before.add();
        before.r.unmount();
        const after = await load();
        expect(after.inFront()).toBe('g1');
        expect(after.framed()).toBe(false);
        expect(after.note()).toContain('Mabel has to load again');
        await flush();
        expect(reload.count).toBe(1);
    });
});

describe('an add answered after its box was closed', () => {
    async function closed(
        next: Guide | null,
        close: (page: Awaited<ReturnType<typeof load>>) => void,
    ) {
        const pc = pcWith(next);
        let answer = () => {};
        pc.asking = new Promise<void>(resolve => (answer = resolve));
        const page = await load();
        await page.add();
        close(page);
        expect(page.address()).toBeNull();
        return { page, answer: () => (answer(), flush()) };
    }
    const cancel = (page: Awaited<ReturnType<typeof load>>) =>
        page.r.click(page.r.button('Cancel'));

    it.each([
        ['Cancel', cancel],
        [
            'Escape',
            (page: Awaited<ReturnType<typeof load>>) =>
                act(() => {
                    page.address()?.dispatchEvent(
                        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
                    );
                }),
        ],
        [
            'a press outside',
            (page: Awaited<ReturnType<typeof load>>) =>
                act(() => {
                    page.r.container
                        .querySelector('.settings-backdrop')
                        ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
                }),
        ],
    ])(
        'GUIDES-20: after %s it only lists the guide: nothing loads or comes in front',
        async (_, close) => {
            const { page, answer } = await closed(guideAt('g1'), close);
            await answer();
            expect(reload.count).toBe(0);
            expect(page.inFront()).toBeNull();
            expect(sessionStorage).toHaveLength(0);
            page.r.click(page.r.button('tab g1'));
            page.r.click(page.r.button('Show it here'));
            expect(reload.count).toBe(1);
        },
    );

    it.each([
        ['saved', guideAt('g1')],
        ['refused', null],
    ])(
        'GUIDES-20: one %s leaves a box opened since, and its half-typed address, alone',
        async (_, next) => {
            const { page, answer } = await closed(next, cancel);
            page.r.click(page.r.button('plus'));
            const input = page.address();
            if (input === null) throw new Error('no second box');
            typeInto(input, 'https://other.exa');
            await answer();
            expect(reload.count).toBe(0);
            expect(page.address()?.value).toBe('https://other.exa');
            expect(page.r.container.querySelector('.guide-add-error')).toBeNull();
        },
    );
});

describe('a guide added on another screen', () => {
    it('GUIDES-22: this one doesn’t load; its button does, and comes back on the guide', async () => {
        const pc = pcWith(null);
        pc.guides = [guideAt('g1')];
        const page = await load();
        page.r.click(page.r.button('tab g1'));
        expect(page.framed()).toBe(false);
        expect(reload.count).toBe(0);
        page.r.click(page.r.button('Show it here'));
        expect(reload.count).toBe(1);
        page.r.unmount();
        pc.allowed = [SITE];
        const after = await load();
        expect(after.inFront()).toBe('g1');
        expect(after.framed()).toBe(true);
    });

    it('GUIDES-22: its button keeps the Chat message not sent yet, for the page it loads', async () => {
        const pc = pcWith(null);
        pc.guides = [guideAt('g1')];
        const page = await load(true, 'where do I');
        page.r.click(page.r.button('tab g1'));
        page.r.click(page.r.button('Show it here'));
        expect(reload.count).toBe(1);
        expect(keptDraft()).toBe('where do I');
    });
});
