import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import type { Guide } from './guides.js';

/* an add that loads the page leaves its guide's id in sessionStorage for the next mount to find */
vi.mock('../connection/reload-document.js', () => ({ reloadDocument: () => {} }));
const { useGuideTabs } = await import('./useGuideTabs.js');

const IGN: Guide = {
    id: 'g1',
    name: 'IGN',
    url: 'https://www.ign.com/g',
    frame: 'allowed',
    icon: false,
};
const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
const flush = () => act(() => new Promise<void>(r => setTimeout(r, 0)));
beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('useGuideTabs', () => {
    it('GUIDES-11: the page of a guide closes once it is removed, and stays when the removal fails', async () => {
        let fail = true;
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
            if (init?.method !== 'POST') return json({ guides: { oot: [IGN] }, frameOrigins: [] });
            return fail
                ? json({ error: 'no such guide' }, 404)
                : json({ guides: { oot: [] }, frameOrigins: [] });
        });
        const h = renderHook(() => useGuideTabs('oot', 0, ''));
        await flush();
        act(() => h.result.current.openGuide('g1'));
        expect(h.result.current.open?.id).toBe('g1');
        await act(async () => {
            await h.result.current.remove('g1');
        });
        expect(h.result.current.open?.id).toBe('g1');
        expect(h.result.current.removeError).toEqual({ guideId: 'g1', message: 'no such guide' });
        fail = false;
        await act(async () => {
            await h.result.current.remove('g1');
        });
        expect(h.result.current.open).toBeNull();
    });

    it('GUIDES-11: a removal that finishes after another guide was opened leaves that one in front', async () => {
        const OTHER: Guide = { ...IGN, id: 'g2', name: 'Other', url: 'https://example.org/o' };
        let finish: () => void = () => {};
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
            if (init?.method !== 'POST')
                return json({ guides: { oot: [IGN, OTHER] }, frameOrigins: [] });
            return new Promise<Response>(r => {
                finish = () =>
                    r(new Response(JSON.stringify({ guides: { oot: [OTHER] }, frameOrigins: [] })));
            });
        });
        const h = renderHook(() => useGuideTabs('oot', 0, ''));
        await flush();
        act(() => h.result.current.openGuide('g1'));
        let pending: Promise<boolean> = Promise.resolve(false);
        act(() => {
            pending = h.result.current.remove('g1');
        });
        act(() => h.result.current.openGuide('g2'));
        await act(async () => {
            finish();
            await pending;
        });
        expect(h.result.current.open?.id).toBe('g2');
    });

    it('GUIDES-11: opening the add box clears an earlier failure, and with no game it says why nothing can be added', async () => {
        vi.stubGlobal('fetch', () => json({ guides: {}, frameOrigins: [] }));
        const h = renderHook(() => useGuideTabs(null, 0, ''));
        await flush();
        await act(async () => {
            await h.result.current.add('https://x.example.org', '');
        });
        expect(h.result.current.addError).toMatch(/Open a game/);
        act(() => h.result.current.setAdding(true));
        expect(h.result.current.addError).toBeNull();
        expect(h.result.current.adding).toBe(true);
    });

    /** A PC that answers a save when `answer()` is called; the add is sent from an open box. */
    async function askingSite(game: { id: string | null }) {
        let release: () => void = () => {};
        const asking = new Promise<void>(resolve => (release = resolve));
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
            if (init?.method !== 'POST') return json({ guides: { oot: [] }, frameOrigins: [] });
            return asking.then(() =>
                json({ guide: IGN, guides: { oot: [IGN] }, frameOrigins: ['https://www.ign.com'] }),
            );
        });
        const hook = renderHook(() => useGuideTabs(game.id, 0, ''));
        await flush();
        act(() => hook.result.current.setAdding(true));
        let sent: Promise<boolean> = Promise.resolve(false);
        act(() => {
            sent = hook.result.current.add('https://www.ign.com/g', '');
        });
        const answer = async () => {
            await act(async () => {
                release();
                await sent;
            });
            return sent;
        };
        return { hook, answer };
    }

    it('GUIDES-20: an add answered after the game changed or stopped only lists the guide', async () => {
        const game: { id: string | null } = { id: 'oot' };
        const pc = await askingSite(game);
        game.id = null;
        pc.hook.rerender();
        expect(await pc.answer()).toBe(false);
        expect(pc.hook.result.current.openId).toBeNull();
    });

    it('GUIDES-20: an add whose box has gone from the screen only lists the guide', async () => {
        const pc = await askingSite({ id: 'oot' });
        act(() => pc.hook.result.current.boxGone());
        expect(await pc.answer()).toBe(false);
        expect(pc.hook.result.current.openId).toBeNull();
    });

    it('GUIDES-20: "+" pressed again behind the open box is no new box: the add still closes it', async () => {
        const pc = await askingSite({ id: 'oot' });
        act(() => pc.hook.result.current.setAdding(true));
        expect(await pc.answer()).toBe(true);
        expect(pc.hook.result.current.openId).toBe('g1');
    });
});
