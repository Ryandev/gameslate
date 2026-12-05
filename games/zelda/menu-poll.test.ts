import { type GamePlugin } from '@gameslate/sdk/plugin';
import { gameMemoryOf, type MemoryReader } from '@gameslate/sources';
import { describe, expect, it } from 'vitest';
import { twoShipPlugin } from '../2ship2harkinian/source.js';
import { shipOfHarkinianPlugin } from '../ship-of-harkinian/source.js';

/* The title and file-select screens: gPlayState is null and the save context is still empty. */
const fakeMenuProcess = (): MemoryReader => ({
    pid: 1,
    exePath: '/game',
    buildId: null,
    isPie: false,
    moduleBase: 0n,
    symbols: new Map(),
    refreshMappings: () => undefined,
    imageRegions: () => [],
    readableRegions: () => [],
    isValidRange: () => true,
    resolveSymbol: name => ({ gSaveContext: 0x100000n, gPlayState: 0x200000n })[name] ?? null,
    read: (_address, length) => Buffer.alloc(length),
    close: () => undefined,
});

describe.each<[string, GamePlugin]>([
    ['2Ship', twoShipPlugin],
    ['Ship of Harkinian', shipOfHarkinianPlugin],
])('%s outside gameplay', (_name, plugin) => {
    /* Regression: the "no PlayState" frame counter advanced on every read, so the seqlock's two
     * reads never matched and the menus were never reported (the decoder has a menu phase). */
    it('reports the menu instead of nothing', () => {
        const session = plugin.createSession(gameMemoryOf(fakeMenuProcess()));
        const state = session?.poll();
        expect(state?.phase).toBe('menu');
        expect(state?.locationId).toBe('file_select');
    });
});
