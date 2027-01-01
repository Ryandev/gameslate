import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIVE_ENGINE_MAX_BYTES, readPluginManifest } from '@mabelguide/sdk/host';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { loadRigPlugins, newRigRoot, openRigOver, writeRigPlugin } from '../testing/open-rig.js';
import { inspectInOwnEngine } from './install-check.js';
import { loadEngines, updateEngines } from './load-engine.js';

/* A plugin is loaded and checked with the memory it is opened with (PLUGINLOAD-33). */

/* pieces of 21 MB, each small enough for the engine's own limit */
const holding = (pieces: number) =>
    `globalThis.held = Array.from({ length: ${pieces} }, () => new Uint8Array(21 * 1024 * 1024));`;
const TOO_LARGE = holding(4);
const log = () => undefined;
const opts = {
    coreVersion: '9.9.9',
    log,
    gameFolders: gameFolderRoots('/home/user', log),
};

let root = '';
beforeEach(() => {
    root = newRigRoot();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function manifestIn(dir: string) {
    const read = readPluginManifest(dir);
    if ('problem' in read) throw new Error(read.problem);
    return read.manifest;
}

const installCheck = (dir: string) =>
    inspectInOwnEngine(dir, manifestIn(dir), { ...opts, engineDropped: () => undefined }).catch(
        (error: unknown) => String(error),
    );

describe('PLUGINLOAD-33: a plugin too large to be opened', () => {
    it('PLUGINLOAD-33: is refused by the install check and the load, for its memory, and the others load', async () => {
        const dir = writeRigPlugin(root, { code: { top: TOO_LARGE } });
        writeRigPlugin(root, { id: 'other', game: 'other-game' });
        expect(await installCheck(dir)).toMatch(/out of memory/);
        const loaded = await loadRigPlugins(root);
        expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['other']);
        expect(loaded.refused).toMatchObject([
            { name: 'demo', reason: expect.stringMatching(/out of memory/) },
        ]);
    });

    it.each([
        ['the load', () => loadEngines(manifestIn(writeRigPlugin(root, { code: {} })))],
        ['an update a launch wrapper takes', updateEngines],
    ])('PLUGINLOAD-33: %s gives the memory of an opening and no more', async (_by, engines) => {
        const { engine } = await engines();
        const memory = engine.getWasmMemory();
        const pagesLeft = (LIVE_ENGINE_MAX_BYTES - memory.buffer.byteLength) / 65_536;
        expect(() => memory.grow(pagesLeft + 1)).toThrow(RangeError);
        memory.grow(pagesLeft);
        expect(memory.buffer.byteLength).toBe(LIVE_ENGINE_MAX_BYTES);
    });

    it('PLUGINLOAD-33: one that fits is taken by the check, the load and the opening, whatever its asset code fills beside it', async () => {
        const dir = writeRigPlugin(root, {
            code: { top: holding(2) },
            assets: `${holding(2)} globalThis.__gsAssets = { games: () => ['demo-game'] };`,
        });
        expect(await installCheck(dir)).toBeNull();
        const loaded = await loadRigPlugins(root);
        expect(loaded.refused).toEqual([]);
        const { opener } = openRigOver(() => loaded);
        expect(await opener.open('demo')).toMatchObject({ success: true });
    });
});
