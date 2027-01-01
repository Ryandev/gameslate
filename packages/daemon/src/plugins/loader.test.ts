import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
    MAPS_SINCE_SDK,
    PluginManifestSchema,
    type PluginManifest,
    SDK_API,
    SDK_VERSION,
    type GamePack,
} from '@mabelguide/sdk';
import { loadQuickJs, PluginSandbox, readPluginManifest } from '@mabelguide/sdk/host';
import { assetCodeHash } from '../assets/build-record.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import {
    assetCodeOf,
    disposeReplaced,
    inspectForInstall,
    loadPlugins,
    packProvidersOf,
    packSourceOf,
    sameFolder,
} from './loader.js';
import { posixHost } from '../game-folders/folder-host.js';
import { inspectGamesForInstall } from './install-check.js';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import { WITHDRAWN_REFUSAL } from '../install/withdrawn.js';
import { rigMemory } from '../testing/open-rig.js';

/* A plugin folder with a tiny sandbox script (and optional extractor module); each test bends
 * one thing about it. */
let seq = 0;
/* a module with no imports: (a, b) => a + b */
const ADD_WASM = Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 97, 100,
    100, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11,
]);
const sha = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
function writeRegistry(dir: string, files: Record<string, object>): void {
    for (const [rel, body] of Object.entries(files)) {
        const file = path.join(dir, 'registry', rel);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(body));
    }
}

/* live code that describes itself as `id`, with a source for each game */
function tinyLiveCode(id: string, sourceGames = ['demo-game'], buildIds: string[] = []): string {
    const sources = sourceGames.map(gameId => ({
        gameId,
        stateSchemaVersion: 2,
        capabilities: [],
        supportedBuildIds: buildIds.map(b => [b, { region: 'us' }]),
        executableHints: [],
    }));
    const description = { id, packs: [], sources };
    return `globalThis.__gs = { describe: () => ${JSON.stringify(JSON.stringify(description))} };\n`;
}

/* the manifest's `wasm` list for these modules, if any */
const wasmEntries = (wasm?: Record<string, Uint8Array>) =>
    wasm
        ? { wasm: Object.entries(wasm).map(([file, bytes]) => ({ file, sha256: sha(bytes) })) }
        : {};

function writeFiles(dir: string, files: Record<string, Uint8Array> = {}): void {
    for (const [file, bytes] of Object.entries(files))
        fs.writeFileSync(path.join(dir, file), bytes);
}

function writePlugin(
    root: string,
    opts: {
        id?: string;
        codeId?: string;
        games?: string[];
        sourceGames?: string[];
        /** build ids the live code matches */
        codeBuilds?: string[];
        /** builds the manifest lists for each game (absent: the code's builds, as programs;
         * null: no `builds` key) */
        builds?: Array<string | Record<string, string>> | null;
        sdkApi?: number;
        testedWith?: string[];
        minSdk?: string;
        tamper?: boolean;
        /** live.js in place of the tiny one */
        code?: string;
        version?: string;
        /** an older contract's unsandboxed module, named in the manifest */
        extract?: string;
        assets?: string;
        /** WebAssembly modules beside the code, by file name */
        wasm?: Record<string, Uint8Array>;
        aliases?: string[];
        /** files under registry/, as JSON */
        registry?: Record<string, object>;
        /** folders each game offers its asset code */
        folders?: string[];
    } = {},
): void {
    const id = opts.id ?? 'demo';
    const dir = path.join(root, `${id}-${seq++}`);
    fs.mkdirSync(dir, { recursive: true });
    const code = opts.code ?? tinyLiveCode(opts.codeId ?? id, opts.sourceGames, opts.codeBuilds);
    fs.writeFileSync(path.join(dir, 'live.js'), code);
    if (opts.tamper) fs.appendFileSync(path.join(dir, 'live.js'), '// changed\n');
    const manifest = {
        id,
        name: 'Demo',
        version: opts.version ?? '1.0.0',
        sdkApi: opts.sdkApi ?? SDK_API,
        testedWith: opts.testedWith ?? ['9.9.9'],
        /* undefined is left out of the JSON */
        minSdk: opts.minSdk,
        code: { file: 'live.js', sha256: sha(code) },
        ...(opts.extract ? { extract: { file: 'extract.mjs', sha256: sha(opts.extract) } } : {}),
        ...(opts.assets ? { assets: { file: 'assets.js', sha256: sha(opts.assets) } } : {}),
        ...wasmEntries(opts.wasm),
        games: (opts.games ?? ['demo-game']).map(g => ({
            id: g,
            title: g,
            ...(opts.aliases ? { aliases: opts.aliases } : {}),
            ...(opts.builds === null
                ? {}
                : { builds: listedBuilds(opts.builds ?? opts.codeBuilds ?? []) }),
            ...(opts.folders ? { inputs: [{ label: 'Files', folders: opts.folders }] } : {}),
        })),
    };
    if (opts.extract) fs.writeFileSync(path.join(dir, 'extract.mjs'), opts.extract);
    if (opts.assets) fs.writeFileSync(path.join(dir, 'assets.js'), opts.assets);
    writeFiles(dir, opts.wasm);
    writeRegistry(dir, opts.registry ?? {});
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
}

/* a build id alone is a program called `<id>.exe` */
const listedBuilds = (builds: ReadonlyArray<string | Record<string, string>>) =>
    builds.map(b => (typeof b === 'string' ? { id: b, name: `${b}.exe`, kind: 'program' } : b));

async function load(dirs: string[]) {
    const lines: string[] = [];
    const loaded = await loadPlugins(dirs, {
        coreVersion: '9.9.9',
        log: l => lines.push(l),
        gameFolders: GAME_FOLDERS,
    });
    return { loaded, lines, ids: loaded.plugins.map(p => p.manifest.id) };
}

const gameManifest = (gameId: string) => ({
    schemaVersion: 1,
    gameId,
    requiresStateSchema: 2,
    title: gameId,
    capabilities: [],
    locations: {},
    items: {},
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugins-'));

/* the tests' plugins ask for no folders, but for the ones that do */
const GAME_FOLDERS = {
    home: '/home/user',
    folders: ['/home/user/Games'],
    steamLibraries: [],
    never: [],
    dropped: [],
    homePath: '/home/user',
    host: posixHost,
    buildFoldersProblem: null,
};

describe('loadPlugins', () => {
    it('loads a valid plugin and its sources, without warnings', async () => {
        const root = tmp();
        writePlugin(root);
        const { loaded, lines, ids } = await load([root]);
        expect(ids).toEqual(['demo']);
        expect(loaded.sources.map(s => s.gameId)).toEqual(['demo-game']);
        /* GAMECODE-06 tells plugins apart by this: a source without it is one owner with every other */
        expect(loaded.sources.map(s => s.pluginId)).toEqual(['demo']);
        expect(lines).toEqual([]);
        /* each game's pack is known to come from this plugin build */
        expect(packProvidersOf(loaded.plugins)).toEqual(
            new Map([['demo-game', { id: 'demo', version: '1.0.0' }]]),
        );
    });

    it('WINGAME-20: with a folder named, only that plugin loads, and its pin is the given index', async () => {
        const root = tmp();
        writePlugin(root, { id: 'one', games: ['game-one'], sourceGames: ['game-one'] });
        writePlugin(root, { id: 'two', games: ['game-two'], sourceGames: ['game-two'] });
        expect((await load([root])).ids.sort()).toEqual(['one', 'two']);
        const dirs = fs.readdirSync(root).map(d => path.join(root, d));
        const only = dirs.find(d => path.basename(d).startsWith('one-')) ?? '';
        const loaded = await loadPlugins([root], {
            coreVersion: '9.9.9',
            log: () => {},
            gameFolders: GAME_FOLDERS,
            only,
        });
        expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['one']);
        const manifest = loaded.plugins[0]?.manifest;
        if (!manifest) throw new Error('not loaded');
        const known = [
            {
                id: 'one',
                repo: 'developer/local',
                version: manifest.version,
                url: `https://github.com/developer/local/releases/download/v${manifest.version}/one-${manifest.version}.zip`,
                sha256: '0'.repeat(64),
                manifest,
            },
        ];
        const pinned = await loadPlugins([root], {
            coreVersion: '9.9.9',
            log: () => {},
            gameFolders: GAME_FOLDERS,
            only,
            known,
        });
        expect(loaded.sources.map(s => s.releasePinned)).toEqual([false]);
        expect(pinned.sources.map(s => s.releasePinned)).toEqual([true]);
    });

    it('refuses code that does not match its hash', async () => {
        const root = tmp();
        writePlugin(root, { tamper: true });
        const { loaded, ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(lines.join('\n')).toMatch(/refused demo.*doesn't match its hash/);
        expect(loaded.refused).toEqual([
            { name: 'demo', version: '1.0.0', reason: expect.stringMatching(/match its hash/) },
        ]);
    });

    it.each([SDK_API - 1, SDK_API + 1])(
        'refuses a plugin built for contract %i, the one before included',
        async sdkApi => {
            const root = tmp();
            writePlugin(root, { sdkApi });
            const { ids, loaded } = await load([root]);
            expect(ids).toEqual([]);
            expect(loaded.refused[0]?.reason).toBe(
                `built for plugin contract ${sdkApi}, this core speaks ${SDK_API}`,
            );
        },
    );

    it('SETTINGS-66: refuses a plugin that needs a newer sdk than the core has, naming both', async () => {
        const root = tmp();
        writePlugin(root, { minSdk: '99.0.0' });
        const { ids, loaded } = await load([root]);
        expect(ids).toEqual([]);
        expect(loaded.refused[0]?.reason).toBe(
            `This plugin needs a newer Mabel: update Mabel and try again (it needs sdk 99.0.0 or later; this one has ${SDK_VERSION}).`,
        );
    });

    it('SETTINGS-147: a plugin that needs a newer Mabel is refused with that, not with a schema error from a newer manifest', async () => {
        const root = tmp();
        /* a folder an older core's schema refuses, as a newer manifest's new field would be */
        writePlugin(root, { minSdk: '99.0.0', folders: ['/not/a/game/folder'] });
        const { ids, loaded } = await load([root]);
        expect(ids).toEqual([]);
        const reason = loaded.refused[0]?.reason ?? '';
        expect(reason).toContain('This plugin needs a newer Mabel');
        expect(reason).not.toContain('invalid manifest');
        expect(reason).not.toContain('games.0');
    });

    it('SETTINGS-147: a manifest that is invalid without asking for a newer Mabel still says so', async () => {
        const root = tmp();
        writePlugin(root, { folders: ['/not/a/game/folder'] });
        const { loaded } = await load([root]);
        expect(loaded.refused[0]?.reason).toContain('invalid manifest');
    });

    it.each([[undefined], [SDK_VERSION], ['0.14.0']])(
        'SETTINGS-67: loads a plugin whose minSdk is %s',
        async minSdk => {
            const root = tmp();
            writePlugin(root, minSdk ? { minSdk } : {});
            expect((await load([root])).ids).toEqual(['demo']);
        },
    );

    it('loads a plugin not tested with this core, with a warning', async () => {
        const root = tmp();
        writePlugin(root, { testedWith: ['1.0.0'] });
        const { ids, lines } = await load([root]);
        expect(ids).toEqual(['demo']);
        expect(lines.join('\n')).toMatch(/wasn't tested with core 9\.9\.9/);
    });

    describe('PLUGINS-50: plugins shipped with this core say nothing of what they were tested with', () => {
        const pinnedList = (manifests: PluginManifest[]) =>
            manifests.map(manifest => ({
                id: manifest.id,
                repo: 'developer/local',
                version: manifest.version,
                url: `https://github.com/developer/local/releases/download/v${manifest.version}/${manifest.id}.zip`,
                sha256: '0'.repeat(64),
                manifest,
            }));
        async function loadWith(root: string, pin: (found: PluginManifest[]) => PluginManifest[]) {
            const found = fs.readdirSync(root).flatMap(name => {
                const read = readPluginManifest(path.join(root, name));
                return 'manifest' in read ? [read.manifest] : [];
            });
            const lines: string[] = [];
            const second = await loadPlugins([root], {
                coreVersion: '9.9.9',
                log: l => lines.push(l),
                gameFolders: GAME_FOLDERS,
                known: pinnedList(pin(found)),
            });
            return { lines, ids: second.plugins.map(p => p.manifest.id), second };
        }
        const stale = (lines: string[]) => lines.filter(l => /wasn't tested with core/.test(l));

        it('PLUGINS-50: nine pinned plugins tested with an older core log no such line', async () => {
            const root = tmp();
            for (let i = 0; i < 9; i++)
                writePlugin(root, {
                    id: `ours-${i}`,
                    games: [`game-${i}`],
                    sourceGames: [`game-${i}`],
                    testedWith: ['1.0.0'],
                });
            const { lines, ids } = await loadWith(root, all => all);
            expect(ids).toHaveLength(9);
            expect(stale(lines)).toEqual([]);
        });

        it('PLUGINS-50: a plugin that is not pinned keeps its line, and one pinned beside it does not', async () => {
            const root = tmp();
            writePlugin(root, {
                id: 'ours',
                games: ['g1'],
                sourceGames: ['g1'],
                testedWith: ['1.0.0'],
            });
            writePlugin(root, {
                id: 'added',
                games: ['g2'],
                sourceGames: ['g2'],
                testedWith: ['1.0.0'],
            });
            const { lines } = await loadWith(root, all => all.filter(m => m.id === 'ours'));
            expect(stale(lines)).toHaveLength(1);
            expect(stale(lines)[0]).toContain('added 1.0.0');
        });

        it('PLUGINS-50: a pinned plugin whose minSdk is above the core still fails loudly', async () => {
            const root = tmp();
            writePlugin(root, {
                id: 'ours',
                games: ['g1'],
                testedWith: ['1.0.0'],
                minSdk: '99.0.0',
            });
            const { lines, ids } = await loadWith(root, all => all);
            expect(ids).toEqual([]);
            expect(lines.join('\n')).toMatch(/needs a newer Mabel/);
        });
    });

    /* "Closing the sandbox" item 4: what is read is what the player agreed to */
    it.each([
        ['declared', ['aaaa'], ['aaaa'], ['demo']],
        ['not declared', ['aaaa', 'bbbb'], ['aaaa'], []],
        ['declared as none', ['aaaa'], [], []],
    ])(
        'SETTINGS-47: loads code matching builds %s, or refuses it',
        async (_, codeBuilds, builds, want) => {
            const root = tmp();
            writePlugin(root, { codeBuilds, builds });
            const { ids, loaded } = await load([root]);
            expect(ids).toEqual(want);
            if (want.length === 0) {
                expect(loaded.refused[0]?.reason).toMatch(/reads builds its manifest doesn't list/);
            }
        },
    );

    /* M3 (security audit 2026-12-12): a manifest listing no builds skipped the check, so its code
     * could match any process under a wrapper */
    it.each([SDK_API])(
        'SETTINGS-47: refuses, at contract %i, code reading a game whose manifest lists no builds',
        async sdkApi => {
            const root = tmp();
            writePlugin(root, { sdkApi, codeBuilds: ['aaaa'], builds: null });
            const { ids, loaded } = await load([root]);
            expect(ids).toEqual([]);
            expect(loaded.refused).toEqual([
                {
                    name: 'demo',
                    version: '1.0.0',
                    reason: "its code reads games whose builds its manifest doesn't list (demo-game): a game it reads must list them",
                },
            ]);
        },
    );

    it('SETTINGS-50, SETTINGS-832: refuses a contract-4 plugin, whose build says no kind, in plain words', async () => {
        const root = tmp();
        writePlugin(root, {
            sdkApi: 4,
            codeBuilds: ['NTST.2'],
            builds: [{ id: 'NTST.2', name: 'TEST' }],
        });
        const { ids, loaded } = await load([root]);
        expect(ids).toEqual([]);
        expect(loaded.refused[0]?.reason).toContain(
            'built for plugin contract 4, this core speaks 5',
        );
    });

    it('SETTINGS-47: loads a game with no builds that no code reads (its pack alone)', async () => {
        const root = tmp();
        writePlugin(root, { games: ['demo-game', 'pack-only'], sourceGames: ['demo-game'] });
        const dir = fs.readdirSync(root).map(d => path.join(root, d))[0] ?? '';
        const file = path.join(dir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
        delete manifest.games[1].builds;
        fs.writeFileSync(file, JSON.stringify(manifest));
        expect((await load([root])).ids).toEqual(['demo']);
    });

    it('SETTINGS-47: the installer refuses code reading a game that lists no builds', async () => {
        const root = tmp();
        writePlugin(root, { codeBuilds: ['aaaa'], builds: null });
        const dir = fs.readdirSync(root).map(d => path.join(root, d))[0] ?? '';
        const read = readPluginManifest(dir);
        if ('problem' in read) throw new Error(read.problem);
        const opts = { coreVersion: '9.9.9', log: () => {}, gameFolders: GAME_FOLDERS };
        expect(inspectForInstall(await loadQuickJs(), dir, read.manifest, opts)).toMatch(
            /builds its manifest doesn't list \(demo-game\)/,
        );
    });

    it('refuses code whose id differs from its manifest', async () => {
        const root = tmp();
        writePlugin(root, { codeId: 'other' });
        const { ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(lines.join('\n')).toMatch(/says it is other/);
    });

    it("refuses code that reads games its manifest doesn't list", async () => {
        const root = tmp();
        writePlugin(root, { sourceGames: ['demo-game', 'sneaky'] });
        const { ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(lines.join('\n')).toMatch(/sneaky/);
    });

    it('skips an invalid manifest and still loads the others', async () => {
        const root = tmp();
        writePlugin(root, { id: 'good' });
        fs.mkdirSync(path.join(root, 'broken'));
        fs.writeFileSync(path.join(root, 'broken', 'manifest.json'), '{"id": 3}');
        const { loaded, ids, lines } = await load([root]);
        expect(ids).toEqual(['good']);
        expect(lines.join('\n')).toMatch(/invalid manifest/);
        /* Review fix: a refused plugin showed only in the journal; the cog lists it */
        expect(loaded.refused).toEqual([
            { name: 'broken', version: null, reason: expect.stringMatching(/invalid manifest/) },
        ]);
    });

    it("doesn't list a broken folder that another folder's plugin of that id overrides", async () => {
        const [presets, installed] = [tmp(), tmp()];
        fs.mkdirSync(path.join(presets, 'good'));
        fs.writeFileSync(path.join(presets, 'good', 'manifest.json'), '{"id": 3}');
        writePlugin(installed, { id: 'good' });
        const { loaded, ids } = await load([presets, installed]);
        expect(ids).toEqual(['good']);
        expect(loaded.refused).toEqual([]);
    });

    it('runs the live code in the sandbox, where Node is out of reach', async () => {
        const root = tmp();
        writePlugin(root);
        const dir = fs.readdirSync(root)[0] ?? '';
        const code = 'require("fs"); globalThis.__gs = {};\n';
        fs.writeFileSync(path.join(root, dir, 'live.js'), code);
        const manifestFile = path.join(root, dir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
        manifest.code.sha256 = sha(code);
        fs.writeFileSync(manifestFile, JSON.stringify(manifest));
        const { ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(lines.join('\n')).toMatch(/'require' is not defined/);
    });

    it("hands each game's asset jobs the pin categories its pack declares", async () => {
        const root = tmp();
        const pinCategories = [{ id: 'keys', label: 'Keys', shownByDefault: true }];
        const catalogue = Object.fromEntries(
            ['items', 'counters', 'flagSets', 'inventoryLayouts', 'missions', 'collectibles']
                .concat(['reference', 'chips', 'pinRules'])
                .map(k => [k, []]),
        );
        const pack = (id: string, extra: object) => ({
            id,
            title: id,
            world: { unitsPerMeter: 1 },
            catalogue: { ...catalogue, ...extra },
        });
        const description = {
            id: 'demo',
            packs: [pack('a', { pinCategories }), pack('b', {})],
            sources: [],
        };
        writePlugin(root, {
            games: ['a', 'b', 'c'],
            code: `globalThis.__gs = { describe: () => ${JSON.stringify(JSON.stringify(description))} };\n`,
            assets: `globalThis.__gsAssets = { games: () => ['a', 'b', 'c'] };`,
        });
        const { loaded } = await load([root]);
        expect(loaded.assets.get('a')?.pinCategories).toEqual(pinCategories);
        /* a pack declaring none, and a game with no pack */
        expect(loaded.assets.get('b')?.pinCategories).toEqual([]);
        expect(loaded.assets.get('c')?.pinCategories).toBe('no pack');
    });

    it("records each game's sandboxed asset code, refusing games the manifest doesn't list", async () => {
        const assets = (games: string[]) =>
            `globalThis.__gsAssets = { games: () => ${JSON.stringify(games)} };`;
        const good = tmp();
        writePlugin(good, { assets: assets(['demo-game']) });
        const { loaded } = await load([good]);
        expect(loaded.assets.get('demo-game')?.pluginId).toBe('demo');
        /* SETTINGS-45: what a build records it was built with, compared by the asset code's hash */
        expect(loaded.assets.get('demo-game')?.assetCode).toEqual({
            pluginId: 'demo',
            name: 'Demo',
            version: '1.0.0',
            sha256: assetCodeHash(sha(assets(['demo-game'])), []),
        });
        /* its WebAssembly changes the maps too: a module counts in the identity */
        const withWasm = tmp();
        writePlugin(withWasm, { assets: assets(['demo-game']), wasm: { 'add.wasm': ADD_WASM } });
        const wasmCode = (await load([withWasm])).loaded.assets.get('demo-game')?.assetCode;
        expect(wasmCode?.sha256).toBe(
            assetCodeHash(sha(assets(['demo-game'])), [
                { file: 'add.wasm', sha256: sha(ADD_WASM) },
            ]),
        );
        const stray = tmp();
        writePlugin(stray, { assets: assets(['demo-game', 'sneaky']) });
        expect((await load([stray])).lines.join('\n')).toMatch(/asset code covers games.*sneaky/);
    });

    /* not through a loaded plugin: `mapsSince` needs minSdk 0.44.0, which this core's SDK_VERSION
     * doesn't reach yet, so a plugin using it would be refused as needing a newer Mabel */
    it("SETTINGS-152: each game's asset code carries that game's own mapsSince", () => {
        const game = (id: string, mapsSince?: string) => ({
            id,
            title: id,
            ...(mapsSince ? { mapsSince } : {}),
        });
        const manifest = PluginManifestSchema.parse({
            id: 'demo',
            name: 'Demo',
            version: '1.2.0',
            sdkApi: SDK_API,
            minSdk: MAPS_SINCE_SDK,
            code: { file: 'live.js', sha256: sha('live') },
            assets: { file: 'assets.js', sha256: sha('assets') },
            games: [game('one', '1.2.0'), game('two', '1.1.0'), game('three')],
        });
        const codeOf = (id: string) => assetCodeOf(manifest, id, sha('assets'));
        expect(codeOf('one')).toMatchObject({
            pluginId: 'demo',
            version: '1.2.0',
            mapsSince: '1.2.0',
        });
        expect(codeOf('two').mapsSince).toBe('1.1.0');
        expect('mapsSince' in codeOf('three')).toBe(false);
        expect(codeOf('two').sha256).toBe(assetCodeHash(sha('assets'), []));
    });

    /* "Closing the sandbox": no plugin code runs outside the sandbox, presets included */
    it('refuses a plugin whose code throws, still loading the others', async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugins-'));
        writePlugin(root, {
            id: 'broken',
            games: ['broken-game'],
            code: "throw new Error('boom');",
        });
        writePlugin(root);
        const { ids, lines } = await load([root]);
        expect(ids).toEqual(['demo']);
        expect(lines.join('\n')).toMatch(/refused broken 1\.0\.0: failed to load \(.*boom/);
    });

    it('refuses a plugin whose manifest names an extract module', async () => {
        const root = tmp();
        writePlugin(root, { extract: 'export default { id: "demo" };' });
        const { ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(lines.join('\n')).toMatch(/invalid manifest: .*Unrecognized key.*'extract'/);
    });

    it('lets a later folder override a plugin with the same id', async () => {
        const presets = tmp();
        const installed = tmp();
        writePlugin(presets, { version: '1.0.0' });
        writePlugin(installed, { version: '2.0.0' });
        const { loaded } = await load([presets, path.join(presets, 'missing'), installed]);
        expect(loaded.plugins.map(p => p.manifest.version)).toEqual(['2.0.0']);
    });

    /* Review fixes: the owner (switch, input folders) came from the first plugin claiming a game,
     * its code from the last; an alias could hide another plugin's game. */
    it('refuses a plugin whose game id or alias another plugin already provides', async () => {
        const [a, b, c] = [tmp(), tmp(), tmp()];
        writePlugin(a, { id: 'first', aliases: ['dg'] });
        writePlugin(b, { id: 'same-game' });
        writePlugin(c, { id: 'alias-is-id', games: ['dg'], sourceGames: ['dg'] });
        const { loaded, ids, lines } = await load([a, b, c]);
        expect(ids).toEqual(['first']);
        expect(loaded.refused.map(r => r.reason)).toEqual([
            'first already provides demo-game',
            'first already provides dg',
        ]);
        expect(lines.join('\n')).toMatch(/refused same-game .*first already provides demo-game/);
        expect(lines.join('\n')).toMatch(/refused alias-is-id .*first already provides dg/);
    });

    it("serves each game's registry data from the plugin that carries it", async () => {
        const root = tmp();
        writePlugin(root, {
            registry: { 'games/demo-game/manifest.json': gameManifest('demo-game') },
        });
        const { loaded, lines } = await load([root]);
        expect(lines).toEqual([]);
        const dir = loaded.plugins[0]?.dir ?? '';
        expect(loaded.registry).toEqual(new Map([['demo-game', path.join(dir, 'registry')]]));
    });

    it('refuses a plugin whose registry data fails its checks', async () => {
        const root = tmp();
        writePlugin(root, { registry: { 'games/demo-game/manifest.json': gameManifest('other') } });
        const { loaded, ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(loaded.registry.size).toBe(0);
        expect(lines.join('\n')).toMatch(/refused demo.*manifest\.json says it is other/);
    });

    it("refuses a second plugin carrying the same game, keeping the first one's data", async () => {
        const root = tmp();
        const registry = { 'games/demo-game/manifest.json': gameManifest('demo-game') };
        writePlugin(root, { id: 'first', registry });
        writePlugin(root, { id: 'second', registry });
        const { loaded, ids, lines } = await load([root]);
        expect(ids).toEqual(['first']);
        expect(lines.join('\n')).toMatch(/refused second.*first already provides demo-game/);
        expect(loaded.registry.get('demo-game')).toBe(
            path.join(loaded.plugins[0]?.dir ?? '', 'registry'),
        );
    });

    describe('the folders a plugin asks to read', () => {
        const home = () => fs.realpathSync(tmp());
        /* a plugin with asset code asking for `folder`, in a home with ~/.ssh */
        async function loadAsking(folder: string, prepare: (home: string) => void = () => {}) {
            const h = home();
            fs.mkdirSync(path.join(h, '.ssh'));
            fs.mkdirSync(path.join(h, 'Games'));
            prepare(h);
            const root = tmp();
            writePlugin(root, {
                folders: [folder],
                assets: 'globalThis.__gsAssets = { games: () => ["demo-game"] };',
            });
            const lines: string[] = [];
            const gameFolders = gameFolderRoots(h, () => {});
            const loaded = await loadPlugins([root], {
                coreVersion: '9.9.9',
                log: l => lines.push(l),
                gameFolders,
            });
            return { loaded, lines, gameFolders, root };
        }

        it('SETTINGS-40: loads a plugin asking for a game folder', async () => {
            const { loaded } = await loadAsking('~/Games/Demo');
            expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['demo']);
        });

        it('SETTINGS-42, SETTINGS-43: refuses one whose game folder links to ~/.ssh, saying why', async () => {
            const { loaded } = await loadAsking('~/Games/Demo', h =>
                fs.symlinkSync(path.join(h, '.ssh'), path.join(h, 'Games/Demo')),
            );
            expect(loaded.plugins).toEqual([]);
            expect(loaded.refused).toEqual([
                {
                    name: 'demo',
                    version: '1.0.0',
                    reason: "asks to read ~/Games/Demo, a link to ~/.ssh: that's your SSH keys",
                },
            ]);
        });

        it('SETTINGS-43: loads one whose folder links to an SD card: that folder just is not offered', async () => {
            const sd = fs.realpathSync(tmp());
            const { loaded } = await loadAsking('~/Games/Demo', h =>
                fs.symlinkSync(sd, path.join(h, 'Games/Demo')),
            );
            expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['demo']);
            expect(loaded.refused).toEqual([]);
        });

        it('SETTINGS-43: the installer refuses it too, before any code runs', async () => {
            const { gameFolders, root } = await loadAsking('~/Games/Demo', h =>
                fs.symlinkSync(h, path.join(h, 'Games/Demo')),
            );
            const dir = fs.readdirSync(root).map(d => path.join(root, d))[0] ?? '';
            const read = readPluginManifest(dir);
            if ('problem' in read) throw new Error(read.problem);
            const opts = { coreVersion: '9.9.9', log: () => {}, gameFolders };
            expect(inspectForInstall(await loadQuickJs(), dir, read.manifest, opts)).toBe(
                'asks to read ~/Games/Demo, a link to ~: your whole home folder',
            );
        });

        it('SETTINGS-41: refuses one asking for ~ or ~/Documents as it reads the manifest', async () => {
            for (const folder of ['~', '~/Documents']) {
                const { loaded } = await loadAsking(folder);
                expect(loaded.plugins).toEqual([]);
                expect(loaded.refused[0]?.reason).toMatch(
                    /starting with ~\/|whole home folder|not a game folder/,
                );
            }
        });
    });

    it('lists a plugin the player hid instead of loading it', async () => {
        const presets = tmp();
        writePlugin(presets, { id: 'shown', games: ['a'], sourceGames: ['a'] });
        writePlugin(presets, { id: 'hidden', games: ['b'], sourceGames: ['b'] });
        const loaded = await loadPlugins([presets], {
            coreVersion: '9.9.9',
            log: () => {},
            isHidden: c => c.manifest.id === 'hidden',
            gameFolders: GAME_FOLDERS,
        });
        expect(loaded.plugins.map(p => p.manifest.id)).toEqual(['shown']);
        expect(loaded.hidden.map(p => p.manifest.id)).toEqual(['hidden']);
        expect(loaded.sources.map(s => s.gameId)).toEqual(['a']);
    });

    /* a reload after one plugin's install mustn't replace another's sources, which would drop
     * the session of a game it is reading */
    it('keeps the loaded code of a plugin whose folder and manifest are unchanged', async () => {
        const root = tmp();
        writePlugin(root, { id: 'kept', games: ['a'], sourceGames: ['a'] });
        writePlugin(root, { id: 'changed', games: ['b'], sourceGames: ['b'] });
        const opts = { coreVersion: '9.9.9', log: () => {}, gameFolders: GAME_FOLDERS };
        const first = await loadPlugins([root], opts);
        const changedDir = first.plugins.find(p => p.manifest.id === 'changed')?.dir ?? '';
        const manifestFile = path.join(changedDir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
        fs.writeFileSync(manifestFile, JSON.stringify({ ...manifest, version: '1.0.1' }));
        const second = await loadPlugins([root], { ...opts, previous: first });
        const sourceOf = (l: typeof first, g: string) => l.sources.find(s => s.gameId === g);
        expect(sourceOf(second, 'a')).toBe(sourceOf(first, 'a'));
        expect(sourceOf(second, 'b')).not.toBe(sourceOf(first, 'b'));
        expect(second.plugins.map(p => p.manifest.version).sort()).toEqual(['1.0.0', '1.0.1']);
    });

    it("keeps an unchanged plugin's packs, registry and asset code", async () => {
        const root = tmp();
        writePlugin(root, {
            id: 'kept',
            games: ['a'],
            sourceGames: ['a'],
            assets: 'globalThis.__gsAssets = { games: () => ["a"] };',
            registry: { 'games/a/manifest.json': gameManifest('a') },
        });
        const opts = { coreVersion: '9.9.9', log: () => {}, gameFolders: GAME_FOLDERS };
        const first = await loadPlugins([root], opts);
        const pack = { id: 'a' } as GamePack;
        first.packs.push(pack);
        /* a fresh load of this folder would now fail: only reuse keeps its parts */
        const dir = first.plugins[0]?.dir ?? '';
        for (const f of ['live.js', 'assets.js', 'registry'])
            fs.rmSync(path.join(dir, f), { recursive: true });
        const second = await loadPlugins([root], { ...opts, previous: first });
        expect(second.plugins.map(p => p.manifest.id)).toEqual(['kept']);
        expect(second.packs).toEqual([pack]);
        expect(second.registry).toEqual(first.registry);
        expect(second.assets.get('a')).toBe(first.assets.get('a'));
        expect(second.registry.size + second.assets.size).toBe(2);
    });

    /* Review fix: a replaced plugin's sandbox (a few MB) was never freed, until restart */
    it('frees the sandbox of a plugin a reload replaced or dropped, and only those', async () => {
        const root = tmp();
        writePlugin(root, { id: 'kept', games: ['a'], sourceGames: ['a'] });
        writePlugin(root, { id: 'changed', games: ['b'], sourceGames: ['b'] });
        writePlugin(root, { id: 'gone', games: ['c'], sourceGames: ['c'] });
        const opts = { coreVersion: '9.9.9', log: () => {}, gameFolders: GAME_FOLDERS };
        const first = await loadPlugins([root], opts);
        const dirOf = (id: string) => first.plugins.find(p => p.manifest.id === id)?.dir ?? '';
        const manifestFile = path.join(dirOf('changed'), 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
        fs.writeFileSync(manifestFile, JSON.stringify({ ...manifest, version: '1.0.1' }));
        fs.rmSync(dirOf('gone'), { recursive: true });
        const spies = new Map(
            [...first.sandboxes].map(([id, sandbox]) => [id, vi.spyOn(sandbox, 'dispose')]),
        );
        const second = await loadPlugins([root], { ...opts, previous: first });
        expect(second.sandboxes.get('kept')).toBe(first.sandboxes.get('kept'));
        disposeReplaced(first, second);
        expect(spies.get('kept')).not.toHaveBeenCalled();
        expect(spies.get('changed')).toHaveBeenCalledOnce();
        expect(spies.get('gone')).toHaveBeenCalledOnce();
        disposeReplaced(second, second);
        expect(spies.get('kept')).not.toHaveBeenCalled();
    });

    it('a reload keeps the plugin a game runs on, and asking for packs closes no sandbox', async () => {
        const root = tmp();
        writePlugin(root, { id: 'kept', games: ['a'], sourceGames: ['a'] });
        writePlugin(root, { id: 'other', games: ['b'], sourceGames: ['b'] });
        const opts = { coreVersion: '9.9.9', log: () => {}, gameFolders: GAME_FOLDERS };
        const first = await loadPlugins([root], opts);
        const catalogue = {
            items: [],
            counters: [],
            flagSets: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: [],
            chips: [],
            pinRules: [],
        };
        first.packs.push(
            { id: 'a', title: 'A', world: { unitsPerMeter: 1 }, catalogue },
            { id: 'b', title: 'B', world: { unitsPerMeter: 1 }, catalogue },
        );
        const spies = [...first.sandboxes.values()].map(s => vi.spyOn(s, 'dispose'));
        const second = await loadPlugins([root], { ...opts, previous: first });
        /* the catalogue the daemon builds after the reload, through the call the caller uses */
        const catalog = new PackCatalog(
            packSourceOf(second),
            [],
            NO_MISSION_LABELS,
            packProvidersOf(second.plugins),
        );
        expect(second.sandboxes.get('kept')).toBe(first.sandboxes.get('kept'));
        expect(catalog.findData('a')?.id).toBe('a');
        expect(catalog.findData('b')?.id).toBe('b');
        expect(catalog.findData('zzz')).toBeUndefined();
        disposeReplaced(first, second);
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    /* Review fix: the sandbox `inspectPlugin` made for an install's checks was never freed */
    it("frees the installer's inspection sandbox at once", async () => {
        const root = tmp();
        writePlugin(root);
        const dispose = vi.spyOn(PluginSandbox.prototype, 'dispose');
        try {
            const dir = fs.readdirSync(root).map(d => path.join(root, d))[0] ?? '';
            const read = readPluginManifest(dir);
            if ('problem' in read) throw new Error(read.problem);
            const opts = { coreVersion: '9.9.9', log: () => {}, gameFolders: GAME_FOLDERS };
            expect(inspectForInstall(await loadQuickJs(), dir, read.manifest, opts)).toBeNull();
            expect(dispose).toHaveBeenCalledOnce();
        } finally {
            dispose.mockRestore();
        }
    });

    it.each([
        ['covers a game its manifest lacks', '() => ["demo-game", "sneaky"]'],
        ['throws', '() => { throw new Error("x"); }'],
    ])('frees the live sandbox of a plugin whose asset code %s', async (_case, games) => {
        const root = tmp();
        writePlugin(root, { assets: `globalThis.__gsAssets = { games: ${games} };` });
        const dispose = vi.spyOn(PluginSandbox.prototype, 'dispose');
        try {
            const { ids, loaded } = await load([root]);
            expect(ids).toEqual([]);
            expect(loaded.sandboxes.size).toBe(0);
            expect(dispose).toHaveBeenCalledOnce();
        } finally {
            dispose.mockRestore();
        }
    });
});

describe('WINGAME-20: which folder `only` names', () => {
    it('WINGAME-20: on Windows a folder differing by letter case alone is the same one; elsewhere not', () => {
        expect(sameFolder('C:\\Dev\\SoH', 'c:\\dev\\soh', true)).toBe(true);
        expect(sameFolder('/dev/SoH', '/dev/soh', false)).toBe(false);
        expect(sameFolder('/dev/soh/', '/dev/soh', false)).toBe(true);
    });
});

describe('the install check, game by game', () => {
    async function installCheck(
        root: string,
        yieldToLoop: () => Promise<void>,
    ): Promise<string | null> {
        const dir = fs.readdirSync(root).map(d => path.join(root, d))[0] ?? '';
        const read = readPluginManifest(dir);
        if ('problem' in read) throw new Error(read.problem);
        return inspectGamesForInstall(await loadQuickJs(), dir, read.manifest, {
            coreVersion: '9.9.9',
            log: () => {},
            gameFolders: GAME_FOLDERS,
            yieldToLoop,
        });
    }
    const twoGames = { games: ['a', 'b'], sourceGames: ['a', 'b'], codeBuilds: ['aaaa'] };

    it('a plugin of one file for two games passes, loads once, and lets pages through between the games', async () => {
        const root = tmp();
        writePlugin(root, twoGames);
        let pages = 0;
        const dispose = vi.spyOn(PluginSandbox.prototype, 'dispose');
        try {
            const result = await installCheck(root, () => {
                pages += 1;
                return Promise.resolve();
            });
            expect(result).toBeNull();
            expect(pages).toBe(1);
            expect(dispose).toHaveBeenCalledOnce();
        } finally {
            dispose.mockRestore();
        }
    });

    it('a refused plugin is refused at its first game, which the answer names, with no page let through after', async () => {
        const root = tmp();
        writePlugin(root, { ...twoGames, tamper: true });
        let pages = 0;
        const result = await installCheck(root, () => {
            pages += 1;
            return Promise.resolve();
        });
        expect(result).toMatch(/^a: .*hash/);
        expect(pages).toBe(0);
    });
});

describe('a route for the sessions', () => {
    it("PLUGINLOAD-14: with a route, a loaded source makes its sessions and its switch-off answer through it, and the load's own sandbox makes none", async () => {
        const root = tmp();
        writePlugin(root);
        const calls: string[] = [];
        const route = {
            createSession: (which: { pluginId: string; gameId: string }) => {
                calls.push(`session ${which.pluginId} ${which.gameId}`);
                return null;
            },
            switchedOff: (pluginId: string, gameId?: string) => {
                calls.push(`off ${pluginId} ${gameId}`);
                return { retryInMs: 7 };
            },
            holdWhileRead: (pluginId: string, gameId?: string) => {
                calls.push(`hold ${pluginId} ${gameId}`);
                return () => undefined;
            },
            withPack: () => {
                throw new Error('no views are asked for here');
            },
        };
        const lines: string[] = [];
        const loaded = await loadPlugins([root], {
            coreVersion: '9.9.9',
            log: l => lines.push(l),
            gameFolders: GAME_FOLDERS,
            route,
        });
        const [source] = loaded.sources;
        expect(source?.createSession(rigMemory())).toBeNull();
        expect(source?.switchedOff?.()).toEqual({ retryInMs: 7 });
        (source as { holdWhileRead?: () => () => void } | undefined)?.holdWhileRead?.();
        /* the game goes to the route with both: a plugin by game is held and switched off by game */
        expect(calls).toEqual([
            'session demo demo-game',
            'off demo demo-game',
            'hold demo demo-game',
        ]);
        expect(lines).toEqual([]);
    });
});

describe('PLUGINS-99: a withdrawn plugin is found and not loaded', () => {
    it('is listed as refused in the core\u2019s words, and nothing of it runs', async () => {
        const root = tmp();
        writePlugin(root);
        const loaded = await loadPlugins([root], {
            coreVersion: '9.9.9',
            log: () => {},
            gameFolders: GAME_FOLDERS,
            isWithdrawn: c => c.manifest.id === 'demo',
        });
        expect(loaded.plugins).toEqual([]);
        expect(loaded.sources).toEqual([]);
        expect(loaded.refused).toEqual([
            { name: 'demo', version: '1.0.0', reason: WITHDRAWN_REFUSAL },
        ]);
    });
});
