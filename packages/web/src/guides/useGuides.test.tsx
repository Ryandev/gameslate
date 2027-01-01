import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import type { Guide } from './guides.js';
import { useGuides } from './useGuides.js';

const IGN: Guide = {
    id: 'g1',
    name: 'IGN',
    url: 'https://www.ign.com/g',
    frame: 'allowed',
    icon: false,
};
const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

afterEach(() => vi.unstubAllGlobals());
const bodyOf = (init: RequestInit): string => (typeof init.body === 'string' ? init.body : '');
const flush = () => act(() => new Promise<void>(r => setTimeout(r, 0)));

describe('useGuides', () => {
    it('GUIDES-10: lists the open game’s guides from the PC, and none for another game or no game', async () => {
        vi.stubGlobal('fetch', () => json({ guides: { oot: [IGN], mm: [] }, frameOrigins: [] }));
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
            if (init?.method !== 'POST') return json({ guides: {}, frameOrigins: [] });
            bodies.push(JSON.parse(bodyOf(init)));
            return json({
                guide: IGN,
                guides: { oot: [IGN] },
                frameOrigins: ['https://www.ign.com'],
            });
        });
        const h = renderHook(() => useGuides('oot'));
        await flush();
        let saved: unknown = null;
        await act(async () => {
            saved = await h.result.current.add('https://www.ign.com/g', 'IGN');
        });
        expect(saved).toEqual({ guide: IGN, needsReload: true });
        expect(bodies).toEqual([{ gameId: 'oot', url: 'https://www.ign.com/g', name: 'IGN' }]);
        expect(h.result.current.guides).toEqual([IGN]);
    });

    it('GUIDES-10: a blank name is not sent, so the PC names the guide', async () => {
        const bodies: unknown[] = [];
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
            if (init?.method !== 'POST') return json({ guides: {}, frameOrigins: [] });
            bodies.push(JSON.parse(bodyOf(init)));
            return json({
                guide: IGN,
                guides: { oot: [IGN] },
                frameOrigins: ['https://www.ign.com'],
            });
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
                : json({ guides: {}, frameOrigins: [] }),
        );
        const h = renderHook(() => useGuides('oot'));
        await flush();
        let saved: unknown = 'x';
        await act(async () => {
            saved = await h.result.current.add('http://x.com', '');
        });
        expect(saved).toBeNull();
        expect(h.result.current.addError).toBe('A guide has to be https');
        expect(h.result.current.listError).toBeNull();
        expect(h.result.current.removeError).toBeNull();
        expect(h.result.current.guides).toEqual([]);
    });

    it('GUIDES-10: removes a guide by its id for this game', async () => {
        const bodies: unknown[] = [];
        vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
            if (init?.method !== 'POST')
                return json({ guides: { oot: [IGN] }, frameOrigins: ['https://www.ign.com'] });
            bodies.push([url, JSON.parse(bodyOf(init))]);
            return json({ guides: { oot: [] }, frameOrigins: [] });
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
        expect(h.result.current.listError).not.toBeNull();
    });

    it.each([
        ['an id that is a path', { ...IGN, id: '../x' }],
        ['an address that is not https', { ...IGN, url: 'http://www.ign.com/g' }],
        ['an address that is not an address', { ...IGN, url: 'javascript:alert(1)' }],
    ])('GUIDES-10: a guide with %s is refused whole, not framed', async (_, bad) => {
        vi.stubGlobal('fetch', () => json({ guides: { oot: [bad] }, frameOrigins: [] }));
        const h = renderHook(() => useGuides('oot'));
        await flush();
        expect(h.result.current.guides).toEqual([]);
        expect(h.result.current.listError).not.toBeNull();
    });

    it('GUIDES-16: a guide saved after the page loaded needs a reload, one the page was served with does not', async () => {
        const NEW = { ...IGN, id: 'g2', url: 'https://new.example.org/x' };
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) =>
            init?.method === 'POST'
                ? json({
                      guide: NEW,
                      guides: { oot: [IGN, NEW] },
                      frameOrigins: ['https://www.ign.com', 'https://new.example.org'],
                  })
                : json({ guides: { oot: [IGN] }, frameOrigins: ['https://www.ign.com'] }),
        );
        const h = renderHook(() => useGuides('oot'));
        await flush();
        await act(async () => {
            await h.result.current.add(NEW.url, '');
        });
        expect(h.result.current.needsReload(IGN)).toBe(false);
        /* the reply to the save names the new origin, but the page's own policy is the first read's */
        expect(h.result.current.needsReload(NEW)).toBe(true);
        expect(h.result.current.needsReload({ ...IGN, via: ['https://cdn.example'] })).toBe(true);
    });

    it('GUIDES-20: a guide added after the first read was lost needs a reload: nothing says its site is allowed', async () => {
        let up = false;
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
            if (!up) return json({ error: 'down' }, 500);
            const now = { guides: { oot: [IGN] }, frameOrigins: ['https://www.ign.com'] };
            return json(init?.method === 'POST' ? { guide: IGN, ...now } : now);
        });
        let tick = 0;
        const h = renderHook(() => useGuides('oot', tick));
        await flush();
        up = true;
        await act(async () => {
            await h.result.current.add(IGN.url, '');
        });
        expect(h.result.current.needsReload(IGN)).toBe(true);
        /* the list read again names the new site, but this page's policy is older */
        tick = 1;
        h.rerender();
        await flush();
        expect(h.result.current.needsReload(IGN)).toBe(true);
    });

    it('GUIDES-21: a page served the policy with no guide sites needs a reload for any', async () => {
        const meta = document.createElement('meta');
        meta.name = 'mabel-policy';
        meta.content = 'strict';
        document.head.append(meta);
        try {
            vi.stubGlobal('fetch', () =>
                json({ guides: { oot: [IGN] }, frameOrigins: ['https://www.ign.com'] }),
            );
            const h = renderHook(() => useGuides('oot'));
            await flush();
            expect(h.result.current.needsReload(IGN)).toBe(true);
        } finally {
            meta.remove();
        }
    });

    it('GUIDES-16: with no first read there is nothing to say a reload is needed for', async () => {
        vi.stubGlobal('fetch', () => json({ error: 'down' }, 500));
        const h = renderHook(() => useGuides('oot'));
        await flush();
        expect(h.result.current.needsReload(IGN)).toBe(false);
    });

    it('GUIDES-11: a failed removal reports as a removal failure, and says so by its own error', async () => {
        vi.stubGlobal('fetch', (_u: string, init?: RequestInit) =>
            init?.method === 'POST'
                ? json({ error: 'no such guide' }, 404)
                : json({ guides: { oot: [IGN] }, frameOrigins: [] }),
        );
        const h = renderHook(() => useGuides('oot'));
        await flush();
        let done = true;
        await act(async () => {
            done = await h.result.current.remove('g1');
        });
        expect(done).toBe(false);
        expect(h.result.current.removeError).toEqual({ guideId: 'g1', message: 'no such guide' });
        expect(h.result.current.addError).toBeNull();
        expect(h.result.current.guides).toEqual([IGN]);
    });

    it('GUIDES-18: reads the list again when told another screen changed it', async () => {
        let list = [IGN];
        let reads = 0;
        vi.stubGlobal('fetch', () => {
            reads += 1;
            return json({ guides: { oot: list }, frameOrigins: [] });
        });
        let tick = 0;
        const h = renderHook(() => useGuides('oot', tick));
        await flush();
        expect(h.result.current.guides).toEqual([IGN]);
        list = [IGN, { ...IGN, id: 'g2', name: 'Other' }];
        tick = 1;
        h.rerender();
        await flush();
        expect(reads).toBe(2);
        expect(h.result.current.guides.map(g => g.id)).toEqual(['g1', 'g2']);
    });
});
