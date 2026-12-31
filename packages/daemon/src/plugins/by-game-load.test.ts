import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LIVE_FILES_SDK, SDK_API } from '@mabelguide/sdk';
import { loadQuickJs } from '@mabelguide/sdk/host';
import type * as SdkHost from '@mabelguide/sdk/host';
import { openedOrReloaded } from '../attach/open-first.js';
import { posixHost } from '../game-folders/folder-host.js';
import { byGamePacks } from '../pack/by-game-packs.js';
import { inspectGamesForInstall } from './install-check.js';
import { loadPlugins, packSourceOf, type LoadedPlugins } from './loader.js';
import { reloadPlugin } from './reload-plugin.js';

/*
 * Plugins by game, loaded the way the daemon loads them: nothing of their code runs at the load
 * (GAMECODE-07), a game is opened when its pack is asked for (#1249 step 6), and a plugin
 * updated under a running wrapper is read again (GAMECODE-13). The fixture is written out here,
 * as the sdk's own tests write theirs, since the sdk's test files aren't part of what it ships.
 */

type HostModule = typeof SdkHost;

/* the loader and the test share one engine, so the test can count the runtimes it makes */
vi.mock('@mabelguide/sdk/host', async importOriginal => {
    const real = await importOriginal<HostModule>();
    const quickJs = await real.loadQuickJs();
    return { ...real, loadQuickJs: (): Promise<QuickJSWASMModule> => Promise.resolve(quickJs) };
});

const GAME_FOLDERS = {
    home: '/home/user',
    folders: [],
    steamLibraries: [],
    never: [],
    dropped: [],
    homePath: '/home/user',
    host: posixHost,
    buildFoldersProblem: null,
};
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const pack = (id: string) => ({
    id,
    title: id,
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
});
const source = (gameId: string) => ({
    gameId,
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: [['abc', { region: 'us' }]],
    executableHints: ['abc.exe'],
});
const describing = (gameId: string, marker = '') =>
    `globalThis.__gs = { describe: () => ${JSON.stringify(
        JSON.stringify({ id: 'p', packs: [pack(gameId)], sources: [source(gameId)] }),
    )}, views: () => '{"facts":[],"statusStrip":null,"timelines":[]}' };${marker}\n`;
const THROWS = 'throw new Error("this file fails as it runs");\n';

/** Writes plugin `p` under a new root: each game's text, or its own describing text. */
function writePlugin(games: Record<string, string | undefined>, version = '1.0.0') {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-by-game-load-'));
    roots.push(root);
    const dir = path.join(root, 'p');
    fs.mkdirSync(dir);
    const manifest = {
        id: 'p',
        name: 'P',
        version,
        sdkApi: SDK_API,
        minSdk: LIVE_FILES_SDK,
        games: Object.entries(games).map(([id, written]) => {
            const text = written ?? describing(id);
            fs.writeFileSync(path.join(dir, `${id}.js`), text);
            return {
                id,
                title: id,
                builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
                live: {
                    file: `${id}.js`,
                    sha256: sha(text),
                    sources: [source(id)],
                    pinCategories: [],
                },
            };
        }),
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    return { root, dir };
}

const options = (extra: object = {}) => ({
    coreVersion: '1.0.0',
    log: () => undefined,
    gameFolders: GAME_FOLDERS,
    sdkVersion: LIVE_FILES_SDK,
    ...extra,
});

async function runtimesMade() {
    return vi.spyOn(await loadQuickJs(), 'newRuntime');
}

describe('GAMECODE-07: loading a plugin by game runs none of its code', () => {
    it('GAMECODE-07: a game whose file throws as it runs loads, and the others open', async () => {
        const { root } = writePlugin({ a: THROWS, b: undefined });
        const runtimes = await runtimesMade();
        const loaded = await loadPlugins([root], options());
        expect(loaded.refused).toEqual([]);
        expect(loaded.sources.map(s => s.gameId)).toEqual(['a', 'b']);
        expect(runtimes).not.toHaveBeenCalled();
        const packs = packSourceOf(loaded);
        expect(packs.lists('a')).toBe(true);
        expect(packs.ask('a')).toMatchObject({ kind: 'unreadable' });
        expect(packs.ask('b')).toMatchObject({ kind: 'pack', written: { id: 'b' } });
        runtimes.mockRestore();
        for (const s of loaded.sandboxes.values()) s.dispose();
    });

    it('GAMECODE-07: a core from before the sdk that opens such files refuses the plugin', async () => {
        const { root } = writePlugin({ a: undefined });
        const loaded = await loadPlugins([root], options({ sdkVersion: '0.61.0' }));
        expect(loaded.plugins).toEqual([]);
        expect(JSON.stringify(loaded.refused)).toMatch(/needs a newer Mabel/);
    });
});

describe('a game is opened when its pack is asked for, once', () => {
    it('forty games asked for in turn, three times over, are forty opens', async () => {
        const ids = Array.from({ length: 40 }, (_, i) => `g${i}`);
        const { root } = writePlugin(Object.fromEntries(ids.map(id => [id, undefined])));
        const loaded = await loadPlugins([root], options());
        const runtimes = await runtimesMade();
        const packs = packSourceOf(loaded);
        for (let round = 0; round < 3; round++)
            for (const id of ids) expect(packs.ask(id)).toMatchObject({ kind: 'pack' });
        expect(runtimes).toHaveBeenCalledTimes(40);
        runtimes.mockRestore();
        for (const s of loaded.sandboxes.values()) s.dispose();
    });

    it('a game that failed is remembered for the load, not opened again', async () => {
        const { root } = writePlugin({ a: THROWS });
        const loaded = await loadPlugins([root], options());
        const runtimes = await runtimesMade();
        const packs = packSourceOf(loaded);
        for (let i = 0; i < 5; i++) expect(packs.ask('a')).toMatchObject({ kind: 'unreadable' });
        expect(runtimes).toHaveBeenCalledTimes(1);
        runtimes.mockRestore();
        for (const s of loaded.sandboxes.values()) s.dispose();
    });

    it('a kept pack still answers after its game was closed for a third', async () => {
        const { root } = writePlugin({ a: undefined, b: undefined, c: undefined });
        const loaded = await loadPlugins([root], options());
        const games = loaded.byGame.get('a');
        if (!games) throw new Error('not loaded by game');
        const packs = byGamePacks(loaded.byGame);
        const first = packs.ask('a');
        if (first.kind !== 'pack') throw new Error('no pack');
        packs.ask('b');
        packs.ask('c');
        expect(games.openIds()).not.toContain('a');
        expect(first.resolved.describeState?.({ gameId: 'a' } as never)).toEqual([]);
        expect(games.openIds()).toContain('a');
        for (const s of loaded.sandboxes.values()) s.dispose();
    });
});

describe('the install check opens each game of a plugin by game', () => {
    it('stops at the second game that is broken, and opens no third', async () => {
        const { dir } = writePlugin({ a: undefined, b: THROWS, c: undefined });
        const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
        const quickJs = await loadQuickJs();
        const { PluginManifestSchema } = await import('@mabelguide/sdk');
        const runtimes = vi.spyOn(quickJs, 'newRuntime');
        const result = await inspectGamesForInstall(
            quickJs,
            dir,
            PluginManifestSchema.parse(manifest),
            { ...options(), yieldToLoop: () => Promise.resolve() },
        );
        expect(result).toMatch(/^b: /);
        expect(runtimes).toHaveBeenCalledTimes(2);
        runtimes.mockRestore();
    });
});

let quickJsOf: QuickJSWASMModule;
beforeAll(async () => {
    quickJsOf = await loadQuickJs();
});

describe('GAMECODE-13: a plugin updated under a running wrapper is read again', () => {
    async function held(dir: string, root: string): Promise<LoadedPlugins> {
        const loaded = await loadPlugins([root], options());
        expect(loaded.plugins.map(p => p.dir)).toEqual([dir]);
        return loaded;
    }

    it('GAMECODE-13: another version in the folder replaces the held one, with nothing refused', async () => {
        const { root, dir } = writePlugin({ a: undefined });
        const loaded = await held(dir, root);
        const [old] = loaded.sources;
        /* the player updates the plugin: another manifest, another file */
        const update = writePlugin({ a: describing('a', ' /* v2 */') }, '2.0.0');
        fs.cpSync(update.dir, dir, { recursive: true });
        expect(old?.open?.()).toMatch(/^a: a\.js doesn't match its hash/);
        const sources = reloadPlugin(await loadQuickJs(), loaded, 'p', options());
        expect(sources?.map(s => s.gameId)).toEqual(['a']);
        expect(sources?.[0]?.open?.()).toBeNull();
        expect(loaded.plugins[0]?.manifest.version).toBe('2.0.0');
    });

    it('GAMECODE-13: a wrapper whose game file was swapped finds the game again with the new version', async () => {
        const { root, dir } = writePlugin({ a: undefined });
        const loaded = await held(dir, root);
        const reading = {
            plugins: [...loaded.sources],
            gate: { refused: () => false },
            reload: (id: string) =>
                reloadPlugin(quickJsOf, loaded, id, options()) ? [...loaded.sources] : null,
        };
        const [stale] = reading.plugins;
        const update = writePlugin({ a: describing('a', ' /* v2 */') }, '2.0.0');
        fs.cpSync(update.dir, dir, { recursive: true });
        const lines: string[] = [];
        /* this tick finds the folder changed and reads it again; the next one opens the game */
        expect(stale && openedOrReloaded(stale, reading, line => lines.push(line))).toBe(false);
        const [fresh] = reading.plugins;
        expect(fresh).not.toBe(stale);
        expect(fresh && openedOrReloaded(fresh, reading, line => lines.push(line))).toBe(true);
    });

    it('GAMECODE-13: a folder that holds the version the wrapper has is not read again, and nothing is freed', async () => {
        const { root, dir } = writePlugin({ a: undefined });
        const loaded = await held(dir, root);
        const freed = [...loaded.sandboxes.values()].map(sandbox => vi.spyOn(sandbox, 'dispose'));
        expect(reloadPlugin(await loadQuickJs(), loaded, 'p', options())).toBeNull();
        for (const spy of freed) expect(spy).not.toHaveBeenCalled();
    });

    it('GAMECODE-13: the same manifest with other bytes is a refusal (GAMECODE-10), not a reload', async () => {
        const { root, dir } = writePlugin({ a: undefined });
        const loaded = await held(dir, root);
        fs.writeFileSync(path.join(dir, 'a.js'), describing('a', ' /* tampered */'));
        expect(reloadPlugin(await loadQuickJs(), loaded, 'p', options())).toBeNull();
        expect(loaded.sources[0]?.open?.()).toMatch(/doesn't match its hash/);
        expect(loaded.plugins[0]?.manifest.version).toBe('1.0.0');
    });
});
