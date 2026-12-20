import { describe, expect, it, vi } from 'vitest';
import { createDemoFetch, NOT_IN_THE_DEMO } from './demoFetch.js';

const origin = 'https://demo.example';
const routes = {
    '/api/packs/doom': {
        status: 200,
        contentType: 'application/json',
        body: '{"a":1}',
        etag: 'W/"x"',
    },
};

function make() {
    const fallback = vi.fn(() => Promise.resolve(new Response('own file')));
    const onUnanswered = vi.fn();
    const f = createDemoFetch({ routes, origin, fallback, onUnanswered });
    return { f, fallback, onUnanswered };
}

describe('the demo page fetch', () => {
    it('DEMO-03: a read the PC would answer is answered from the snapshot, query ignored', async () => {
        const { f, fallback } = make();
        const r = await f('/api/packs/doom?v=3', { cache: 'no-cache' });
        expect(r.status).toBe(200);
        expect(r.headers.get('etag')).toBe('W/"x"');
        expect(await r.json()).toEqual({ a: 1 });
        expect(fallback).not.toHaveBeenCalled();
    });

    it('DEMO-03: a PC path with no answer is 501 not-in-the-demo and is reported, never an empty success', async () => {
        const { f, onUnanswered } = make();
        const r = await f('/api/network');
        expect(r.status).toBe(501);
        expect(await r.json()).toEqual({ error: NOT_IN_THE_DEMO, path: '/api/network' });
        expect(onUnanswered).toHaveBeenCalledWith('GET', '/api/network');
    });

    it("DEMO-37: while the map builds, a read of the game's local assets is the PC's 404 (nothing built yet), and only that; a write is still not in the demo", async () => {
        const onUnanswered = vi.fn();
        let building = true;
        const f = createDemoFetch({
            routes,
            origin,
            fallback: vi.fn(),
            onUnanswered,
            notBuiltYet: path => building && path.startsWith('/local-assets/doom/'),
        });
        expect((await f('/local-assets/doom/assets-manifest.json')).status).toBe(404);
        expect((await f('/local-assets/doom/x', { method: 'POST' })).status).toBe(501);
        expect((await f('/api/network')).status).toBe(501);
        building = false;
        expect((await f('/local-assets/doom/assets-manifest.json')).status).toBe(501);
        expect(onUnanswered).toHaveBeenCalledTimes(3);
    });

    it('DEMO-03: a write to a path that has a read answer is still not in the demo', async () => {
        const { f } = make();
        const r = await f('/api/packs/doom', { method: 'POST', body: '{}' });
        expect(r.status).toBe(501);
    });

    it('DEMO-03: a POST given as a Request object is not in the demo either, and is reported as a POST', async () => {
        const { f, onUnanswered } = make();
        const r = await f(new Request(`${origin}/api/packs/doom`, { method: 'POST', body: '{}' }));
        expect(r.status).toBe(501);
        expect(onUnanswered).toHaveBeenCalledWith('POST', '/api/packs/doom');
    });

    it('DEMO-03: a HEAD of a recorded path has its headers and no body', async () => {
        const { f } = make();
        const r = await f('/api/packs/doom', { method: 'HEAD' });
        expect(r.status).toBe(200);
        expect(r.headers.get('etag')).toBe('W/"x"');
        expect(await r.text()).toBe('');
    });

    it("DEMO-03: the page's own files go to the real fetch", async () => {
        const { f, fallback } = make();
        expect(await (await f('/assets/app.js')).text()).toBe('own file');
        expect(fallback).toHaveBeenCalledOnce();
    });

    it('DEMO-15: a request to another origin is refused, not sent', async () => {
        const { f, fallback } = make();
        await expect(f('https://example.org/x.js')).rejects.toThrow(/outside its own origin/);
        await expect(f(`${origin}.evil.test/api/packs/doom`)).rejects.toThrow();
        expect(fallback).not.toHaveBeenCalled();
    });
});
