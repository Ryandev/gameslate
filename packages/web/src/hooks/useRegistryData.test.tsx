import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hint, hintGraph } from '../testing/fixtures.js';
import { renderHook } from '../testing/renderHook.js';
import { useRegistryData } from './useRegistryData.js';
import { MAPS_UNLOADED } from '../session/registryData.js';

const manifest = JSON.stringify({
    schemaVersion: 1,
    gameId: 'g',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: { temple: { name: 'Temple' } },
    items: {},
});
const hints = JSON.stringify(hintGraph(hint('h1', 'Look up.')));

/* game g has a manifest (unless null), hints and an extraction with one icon; other games nothing */
function stubFetch(manifestBody: string | null) {
    const bodies: Record<string, string | null> = {
        '/games/g/manifest.json': manifestBody,
        '/games/g/hints.json': hints,
        '/local-assets/g/assets-manifest.json': JSON.stringify({ icons: ['sword'] }),
    };
    vi.stubGlobal('fetch', (url: string) => {
        const hit = Object.entries(bodies).find(([end]) => url.endsWith(end))?.[1];
        return Promise.resolve(
            hit != null ? new Response(hit, { status: 200 }) : new Response('', { status: 404 }),
        );
    });
}
const settle = () => act(async () => new Promise(r => setTimeout(r, 0)));

afterEach(() => vi.unstubAllGlobals());

describe('useRegistryData status', () => {
    /* Regression: on launch the map said "No floorplan is registered" while the manifest loaded. */
    it('is loading until the manifest arrives, then ready', async () => {
        stubFetch(manifest);
        const hook = renderHook(() => useRegistryData('g', '/registry', 0));
        expect(hook.result.current.status).toBe('loading');
        await settle();
        expect(hook.result.current.status).toBe('ready');
        expect(hook.result.current.manifest).not.toBeNull();
        hook.unmount();
    });

    it('says it failed when the registry has no manifest, rather than loading forever', async () => {
        stubFetch(null);
        const hook = renderHook(() => useRegistryData('g', '/registry', 0));
        await settle();
        expect(hook.result.current.status).toBe('failed');
        hook.unmount();
    });

    /* 2026-12-05: the PC showed F-Zero X's title beside Doom 64's state: Doom 64 had no registry
     * entry, and the last game's manifest stayed */
    it("drops the last game's manifest when the new game has none", async () => {
        stubFetch(manifest);
        let gameId = 'g';
        const hook = renderHook(() => useRegistryData(gameId, '/registry', 0));
        await settle();
        expect(hook.result.current.manifest).not.toBeNull();
        gameId = 'other';
        hook.rerender();
        expect(hook.result.current.manifest).toBeNull();
        await settle();
        expect(hook.result.current.status).toBe('failed');
        expect(hook.result.current.manifest).toBeNull();
        hook.unmount();
    });

    it('keeps the manifest shown through a re-sync of the same game', async () => {
        stubFetch(manifest);
        let tick = 0;
        const hook = renderHook(() => useRegistryData('g', '/registry', tick));
        await settle();
        tick = 1;
        hook.rerender();
        expect(hook.result.current.manifest).not.toBeNull();
        hook.unmount();
    });

    it("never shows the last game's hints or extracted assets, even before the new game loads", async () => {
        stubFetch(manifest);
        let gameId = 'g';
        const hook = renderHook(() => useRegistryData(gameId, '/registry', 0));
        await settle();
        expect(hook.result.current.hintGraph).not.toBeNull();
        expect(hook.result.current.localAssets.icons.has('sword')).toBe(true);
        gameId = 'other';
        hook.rerender();
        expect(hook.result.current.hintGraph).toBeNull();
        expect(hook.result.current.localAssets.icons.size).toBe(0);
        hook.unmount();
    });

    it('loads afresh when the game is quit and relaunched, rather than reading ready at once', async () => {
        stubFetch(manifest);
        let gameId: string | null = 'g';
        const hook = renderHook(() => useRegistryData(gameId, '/registry', 0));
        await settle();
        gameId = null;
        hook.rerender();
        await settle();
        stubFetch(null);
        gameId = 'g';
        hook.rerender();
        expect(hook.result.current.status).toBe('loading');
        await settle();
        expect(hook.result.current.status).toBe('failed');
        hook.unmount();
    });

    it('is idle with no game', () => {
        stubFetch(manifest);
        const hook = renderHook(() => useRegistryData(null, '/registry', 0));
        expect(hook.result.current.status).toBe('idle');
        hook.unmount();
    });
});

describe('useRegistryData: the maps build notice', () => {
    it("MAP-17: never shows one game's maps notice on another game's Map", async () => {
        const plugin = { pluginId: 'plugin-a', name: 'Plugin A', version: '2.0.0' };
        const older = {
            plugin,
            maps: {
                state: 'built',
                at: '2026-12-06T14:02:00.000Z',
                code: { state: 'older', builtWith: null },
            },
        };
        vi.stubGlobal('fetch', (url: string) => {
            if (url === '/api/maps-built/a') return Promise.resolve(Response.json(older));
            /* game b's answer never comes */
            if (url === '/api/maps-built/b') return new Promise<Response>(() => {});
            return Promise.resolve(new Response(null, { status: 404 }));
        });
        let gameId = 'a';
        const hook = renderHook(() => useRegistryData(gameId, '/registry', 0));
        await settle();
        expect(hook.result.current.mapsBuild).toMatch(/^This game's maps were built with an older/);
        gameId = 'b';
        hook.rerender();
        await settle();
        expect(hook.result.current.mapsBuild).toBeNull();
        hook.unmount();
    });
});

describe('MAP-589: built maps the PC did not answer for are asked for again', () => {
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    afterEach(() => vi.useRealTimers());

    /* the list of pictures fails while `down`; the rest answers */
    const stub = (net: { down: boolean }) => {
        stubFetch(manifest);
        const answer = globalThis.fetch;
        const calls = vi.fn((url: string) =>
            net.down && url.endsWith('/assets-manifest.json')
                ? Promise.reject(new TypeError('Load failed'))
                : answer(url),
        );
        vi.stubGlobal('fetch', calls);
        return calls;
    };

    it('asks again until it is answered, says so meanwhile, then stops asking', async () => {
        vi.useFakeTimers();
        const net = { down: true };
        const calls = stub(net);
        const hook = renderHook(() => useRegistryData('g', '/registry', 0));
        await pass(0);
        expect(hook.result.current.localAssets.extraction).toBe('unknown');
        expect(hook.result.current.mapsProblem).toBe(MAPS_UNLOADED);
        net.down = false;
        await pass(1000);
        expect(hook.result.current.localAssets.icons.has('sword')).toBe(true);
        expect(hook.result.current.mapsProblem).toBeNull();
        const asked = calls.mock.calls.length;
        await pass(120_000);
        expect(calls).toHaveBeenCalledTimes(asked);
        hook.unmount();
    });

    it('keeps the pictures it had when a re-sync fails', async () => {
        vi.useFakeTimers();
        const net = { down: false };
        stub(net);
        let tick = 0;
        const hook = renderHook(() => useRegistryData('g', '/registry', tick));
        await pass(0);
        net.down = true;
        tick = 1;
        hook.rerender();
        await pass(0);
        expect(hook.result.current.localAssets.icons.has('sword')).toBe(true);
        hook.unmount();
    });
});
