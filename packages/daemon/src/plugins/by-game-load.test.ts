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
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { byGamePacks } from '../pack/by-game-packs.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { inspectGamesForInstall } from './install-check.js';
import type { LoadEngines } from './load-engine.js';
import { loadPlugins, packProvidersOf, packSourceOf, type LoadedPlugins } from './loader.js';
import { reloadPlugin, wrapperReload } from './reload-plugin.js';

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
function writePlugin(
    games: Record<string, string | undefined>,
    version = '1.0.0',
    more: { id?: string; into?: string; game?: object } = {},
) {
    const { id = 'p', into } = more;
    const root = into ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gs-by-game-load-'));
    if (!into) roots.push(root);
    const dir = path.join(root, id);
    fs.mkdirSync(dir);
    const manifest = {
        id,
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
                ...more.game,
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

const describedAs = (text: string) => `globalThis.__gs = { describe: () => ${text} };\n`;

describe('GAMECODE-25: a game file that fails in any way is that game’s refusal, through the catalogue', () => {
    const BAD_FILES: Array<[string, string]> = [
        ['exposes no __gs', 'var nothing = 1;\n'],
        ['describes with no text', describedAs('5')],
        ['describes with bad JSON', describedAs('"not json"')],
        ['describes what fails the schema', describedAs('JSON.stringify({ id: "p", packs: 3 })')],
    ];
    it.each(BAD_FILES)(
        'GAMECODE-25: a file that %s gives no views and no pack, and throws nothing',
        async (_name, text) => {
            const { root } = writePlugin({ a: text, b: undefined });
            const loaded = await loadPlugins([root], options());
            const catalog = new PackCatalog(
                packSourceOf(loaded),
                [],
                NO_MISSION_LABELS,
                packProvidersOf(loaded.plugins),
            );
            const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            expect(catalog.viewsMessage('a', { gameId: 'a' } as never)).toBeNull();
            expect(catalog.unreadableReason('a')).toBeDefined();
            expect(catalog.viewsMessage('b', { gameId: 'b' } as never)).not.toBeNull();
            quiet.mockRestore();
            for (const s of loaded.sandboxes.values()) s.dispose();
        },
    );
});

describe('GAMECODE-27: a refusal that passes is kept by neither cache', () => {
    it('GAMECODE-27: a third game asked for while two are read opens once they are let go', async () => {
        const { root } = writePlugin({ a: undefined, b: undefined, c: undefined });
        const loaded = await loadPlugins([root], options());
        const games = loaded.byGame.get('a');
        if (!games) throw new Error('not loaded by game');
        const catalog = new PackCatalog(
            packSourceOf(loaded),
            [],
            NO_MISSION_LABELS,
            packProvidersOf(loaded.plugins),
        );
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        games.open('a');
        games.open('b');
        const release = [games.hold('a'), games.hold('b')];
        expect(catalog.unreadableReason('c')).toMatch(/two games/);
        for (const r of release) r();
        /* both have stopped: the same game opens, through the catalogue that was told no */
        expect(catalog.unreadableReason('c')).toBeUndefined();
        expect(catalog.findData('c')?.id).toBe('c');
        quiet.mockRestore();
        for (const s of loaded.sandboxes.values()) s.dispose();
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

    it('GAMECODE-28: an update that takes a game another plugin provides is not taken, as at a load', async () => {
        const { root, dir } = writePlugin({ a: undefined });
        writePlugin({ b: undefined }, '1.0.0', { id: 'q', into: root });
        const loaded = await loadPlugins([root], options());
        expect(loaded.plugins).toHaveLength(2);
        const update = writePlugin({ a: undefined, b: undefined }, '2.0.0');
        fs.cpSync(update.dir, dir, { recursive: true });
        const lines: string[] = [];
        expect(
            reloadPlugin(quickJsOf, loaded, 'p', options({ log: (l: string) => lines.push(l) })),
        ).toBeNull();
        expect(loaded.plugins.find(p => p.manifest.id === 'p')?.manifest.version).toBe('1.0.0');
        expect(lines.join('\n')).toMatch(/q already provides b/);
    });

    it('GAMECODE-28: an update that asks for a folder no plugin may read is not taken, as at a load', async () => {
        /* a game folder that is a link into the player's SSH keys: only the PC's own look tells */
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-by-game-home-'));
        roots.push(home);
        fs.mkdirSync(path.join(home, '.ssh'));
        fs.mkdirSync(path.join(home, 'Games'));
        fs.symlinkSync(path.join(home, '.ssh'), path.join(home, 'Games', 'g'));
        const gameFolders = gameFolderRoots(home, () => undefined);
        const { root, dir } = writePlugin({ a: undefined });
        const loaded = await loadPlugins([root], options({ gameFolders }));
        const update = writePlugin({ a: undefined }, '2.0.0', {
            game: { inputs: [{ label: 'G', folders: ['~/Games/g'], files: ['a.iso'] }] },
        });
        fs.cpSync(update.dir, dir, { recursive: true });
        const { refused } = await loadPlugins([update.root], options({ gameFolders }));
        /* the premise: the loader refuses that manifest for its folder */
        expect(refused).toHaveLength(1);
        const lines: string[] = [];
        const log = (l: string) => lines.push(l);
        expect(reloadPlugin(quickJsOf, loaded, 'p', options({ log, gameFolders }))).toBeNull();
        expect(loaded.plugins[0]?.manifest.version).toBe('1.0.0');
        /* refused for the folder, in the loader's own words, not for another reason */
        expect(lines.join('\n')).toContain(refused[0]?.reason);
    });

    it('GAMECODE-28: an update that will not load is tried once, not at every tick', async () => {
        const { root, dir } = writePlugin({ a: undefined });
        const loaded = await loadPlugins([root], options());
        const update = writePlugin({ a: undefined }, '2.0.0');
        fs.cpSync(update.dir, dir, { recursive: true });
        /* its file no longer matches the hash its manifest holds: it won't load */
        fs.writeFileSync(path.join(dir, 'a.js'), 'var other = 1;\n');
        const lines: string[] = [];
        const again = () =>
            reloadPlugin(quickJsOf, loaded, 'p', options({ log: (l: string) => lines.push(l) }));
        for (let i = 0; i < 5; i++) expect(again()).toBeNull();
        expect(lines).toHaveLength(1);
    });

    it('GAMECODE-28: failures after the wrapper took an update are reported as before it', async () => {
        const { root, dir } = writePlugin({ a: undefined });
        const records: unknown[] = [];
        const loaded = await loadPlugins(
            [root],
            options({ onProblem: (record: unknown) => records.push(record) }),
        );
        /* a failure of the file's code as it describes, which the sandbox records */
        const update = writePlugin(
            { a: 'globalThis.__gs = { describe: () => { throw new Error("no"); } };\n' },
            '2.0.0',
        );
        fs.cpSync(update.dir, dir, { recursive: true });
        const control = { gate: () => ({ switchedOn: () => [...loaded.sources] }) };
        const reload = wrapperReload({ engine: quickJsOf }, loaded, control);
        const sources = reload('p');
        expect(sources?.[0]?.open?.()).toMatch(/^a: its file failed/);
        expect(records).toHaveLength(1);
    });

    it('PLUGINLOAD-14: each update a wrapper takes has an engine of its own, asked for again until it is ready', async () => {
        const { root, dir } = writePlugin({ a: undefined });
        const loaded = await held(dir, root);
        const control = { gate: () => ({ switchedOn: () => [...loaded.sources] }) };
        const made: Array<(engines: LoadEngines) => void> = [];
        const reload = wrapperReload(
            { engine: quickJsOf },
            loaded,
            control,
            () => new Promise(resolve => made.push(resolve)),
        );
        const update = (version: string) => {
            const next = writePlugin({ a: describing('a', ` /* ${version} */`) }, version);
            fs.cpSync(next.dir, dir, { recursive: true });
        };
        expect(reload('p')).toBeNull();
        expect(made).toHaveLength(0);
        update('2.0.0');
        expect(reload('p')).toHaveLength(1);
        update('3.0.0');
        expect(reload('p')).toBeNull();
        made[0]?.({ engine: quickJsOf });
        await Promise.resolve();
        expect(reload('p')).toHaveLength(1);
        expect(loaded.plugins[0]?.manifest.version).toBe('3.0.0');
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
