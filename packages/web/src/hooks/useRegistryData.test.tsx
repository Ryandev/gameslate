import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { useRegistryData } from './useRegistryData.js';

const REGISTRY =
    process.env.GAMESLATE_REGISTRY_DIR ??
    path.resolve(__dirname, '../../../../../gameslate-registry');
const manifest = fs.readFileSync(
    path.join(REGISTRY, 'games/2ship2harkinian/manifest.json'),
    'utf8',
);

const hints = fs.readFileSync(path.join(REGISTRY, 'games/2ship2harkinian/hints.json'), 'utf8');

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
