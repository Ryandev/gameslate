import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useGuides } from './useGuides.js';

const IGN = { id: 'g1', name: 'IGN', url: 'https://www.ign.com/g', frame: 'allowed', icon: false };
const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

afterEach(() => vi.unstubAllGlobals());
const bodyOf = (init: RequestInit): string => (typeof init.body === 'string' ? init.body : '');
const flush = () => act(() => new Promise<void>(r => setTimeout(r, 0)));

describe('useGuides', () => {
    it('GUIDES-10: lists the open game’s guides from the PC, and none for another game or no game', async () => {
        vi.stubGlobal('fetch', () => json({ guides: { oot: [IGN], mm: [] } }));
        const oot = renderHook(() => useGuides('oot'));
        const none = renderHook(() => useGuides(null));
        const other = renderHook(() => useGuides('mm'));
        await flush();
        expect(oot.result.current.guides).toEqual([IGN]);
        expect(none.result.current.guides).toEqual([]);
        expect(other.result.current.guides).toEqual([]);
    });

    it('GUIDES-10: adds a guide with the address and name, naming the game, and lists it', async () => {
        const bodies: unknown[] = [];
        vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
            if (init?.method !== 'POST') return json({ guides: {} });
            bodies.push(JSON.parse(bodyOf(init)));
            return json({ guide: IGN, guides: { oot: [IGN] } });
        });
        const h = renderHook(() => useGuides('oot'));
        await flush();
        let saved: unknown = null;
        await act(async () => {
            saved = await h.result.current.add('https://www.ign.com/g', 'IGN');
        });
        expect(saved).toEqual(IGN);
        expect(bodies).toEqual([{ gameId: 'oot', url: 'https://www.ign.com/g', name: 'IGN' }]);
        expect(h.result.current.guides).toEqual([IGN]);
    });

    it('GUIDES-10: a blank name is not sent, so the PC names the guide', async () => {
        const bodies: unknown[] = [];
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
            if (init?.method !== 'POST') return json({ guides: {} });
            bodies.push(JSON.parse(bodyOf(init)));
            return json({ guide: IGN, guides: { oot: [IGN] } });
        });
        const h = renderHook(() => useGuides('oot'));
        await flush();
        await act(async () => {
            await h.result.current.add('https://www.ign.com/g', '  ');
        });
        expect(bodies).toEqual([{ gameId: 'oot', url: 'https://www.ign.com/g' }]);
    });

    it('GUIDES-10: the PC’s refusal is shown in its own words and nothing is added', async () => {
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) =>
            init?.method === 'POST'
                ? json({ error: 'A guide has to be https' }, 400)
                : json({ guides: {} }),
        );
        const h = renderHook(() => useGuides('oot'));
        await flush();
        let saved: unknown = 'x';
        await act(async () => {
            saved = await h.result.current.add('http://x.com', '');
        });
        expect(saved).toBeNull();
        expect(h.result.current.error).toBe('A guide has to be https');
        expect(h.result.current.guides).toEqual([]);
    });

    it('GUIDES-10: removes a guide by its id for this game', async () => {
        const bodies: unknown[] = [];
        vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
            if (init?.method !== 'POST') return json({ guides: { oot: [IGN] } });
            bodies.push([url, JSON.parse(bodyOf(init))]);
            return json({ guides: { oot: [] } });
        });
        const h = renderHook(() => useGuides('oot'));
        await flush();
        await act(async () => h.result.current.remove('g1'));
        expect(bodies).toEqual([['/api/guides/remove', { gameId: 'oot', id: 'g1' }]]);
        expect(h.result.current.guides).toEqual([]);
    });

    it('GUIDES-10: a reply that is not a guide list is an error, not a guide', async () => {
        vi.stubGlobal('fetch', () => json({ guides: { oot: [{ id: 5 }] } }));
        const h = renderHook(() => useGuides('oot'));
        await flush();
        expect(h.result.current.guides).toEqual([]);
        expect(h.result.current.error).not.toBeNull();
    });
});
