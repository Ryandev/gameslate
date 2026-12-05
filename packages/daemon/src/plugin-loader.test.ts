import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SDK_API, type GamePack } from '@gameslate/sdk';
import { loadPlugins } from './plugin-loader.js';

/* A plugin folder with a tiny sandbox script (and optional extractor module); each test bends
 * one thing about it. */
let seq = 0;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
function writeRegistry(dir: string, files: Record<string, object>): void {
    for (const [rel, body] of Object.entries(files)) {
        const file = path.join(dir, 'registry', rel);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(body));
    }
}

function writePlugin(
    root: string,
    opts: {
        id?: string;
        codeId?: string;
        games?: string[];
        sourceGames?: string[];
        sdkApi?: number;
        testedWith?: string[];
        tamper?: boolean;
        version?: string;
        extract?: string;
        assets?: string;
        aliases?: string[];
        /** files under registry/, as JSON */
        registry?: Record<string, object>;
    } = {},
): void {
    const id = opts.id ?? 'demo';
    const dir = path.join(root, `${id}-${seq++}`);
    fs.mkdirSync(dir, { recursive: true });
    const sources = (opts.sourceGames ?? ['demo-game']).map(gameId => ({
        gameId,
        stateSchemaVersion: 2,
        capabilities: [],
        supportedBuildIds: [],
        executableHints: [],
    }));
    const description = { id: opts.codeId ?? id, packs: [], sources };
    const code = `globalThis.__gs = { describe: () => ${JSON.stringify(JSON.stringify(description))} };\n`;
    fs.writeFileSync(path.join(dir, 'live.js'), code);
    if (opts.tamper) fs.appendFileSync(path.join(dir, 'live.js'), '// changed\n');
    const manifest = {
        id,
        name: 'Demo',
        version: opts.version ?? '1.0.0',
        sdkApi: opts.sdkApi ?? SDK_API,
        testedWith: opts.testedWith ?? ['9.9.9'],
        code: { file: 'live.js', sha256: sha(code) },
        ...(opts.extract ? { extract: { file: 'extract.mjs', sha256: sha(opts.extract) } } : {}),
        ...(opts.assets ? { assets: { file: 'assets.js', sha256: sha(opts.assets) } } : {}),
        games: (opts.games ?? ['demo-game']).map(g => ({
            id: g,
            title: g,
            ...(opts.aliases ? { aliases: opts.aliases } : {}),
        })),
    };
    if (opts.extract) fs.writeFileSync(path.join(dir, 'extract.mjs'), opts.extract);
    if (opts.assets) fs.writeFileSync(path.join(dir, 'assets.js'), opts.assets);
    writeRegistry(dir, opts.registry ?? {});
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
}

async function load(dirs: string[]) {
    const lines: string[] = [];
    const loaded = await loadPlugins(dirs, { coreVersion: '9.9.9', log: l => lines.push(l) });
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

describe('loadPlugins', () => {
    it('loads a valid plugin and its sources, without warnings', async () => {
        const root = tmp();
        writePlugin(root);
        const { loaded, lines, ids } = await load([root]);
        expect(ids).toEqual(['demo']);
        expect(loaded.sources.map(s => s.gameId)).toEqual(['demo-game']);
        expect(lines).toEqual([]);
    });

    it('refuses code that does not match its hash', async () => {
        const root = tmp();
        writePlugin(root, { tamper: true });
        const { ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(lines.join('\n')).toMatch(/refused demo.*doesn't match its hash/);
    });

    it('refuses a plugin built for another contract version', async () => {
        const root = tmp();
        writePlugin(root, { sdkApi: SDK_API + 1 });
        const { ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(lines.join('\n')).toMatch(/plugin contract/);
    });

    it('loads a plugin not tested with this core, with a warning', async () => {
        const root = tmp();
        writePlugin(root, { testedWith: ['1.0.0'] });
        const { ids, lines } = await load([root]);
        expect(ids).toEqual(['demo']);
        expect(lines.join('\n')).toMatch(/wasn't tested with core 9\.9\.9/);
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
        const { ids, lines } = await load([root]);
        expect(ids).toEqual(['good']);
        expect(lines.join('\n')).toMatch(/invalid manifest/);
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

    it("records each game's sandboxed asset code, refusing games the manifest doesn't list", async () => {
        const assets = (games: string[]) =>
            `globalThis.__gsAssets = { games: () => ${JSON.stringify(games)} };`;
        const good = tmp();
        writePlugin(good, { assets: assets(['demo-game']) });
        const { loaded } = await load([good]);
        expect(loaded.assets.get('demo-game')?.pluginId).toBe('demo');
        const stray = tmp();
        writePlugin(stray, { assets: assets(['demo-game', 'sneaky']) });
        expect((await load([stray])).lines.join('\n')).toMatch(/asset code covers games.*sneaky/);
    });

    it('loads the after-assets steps file, checked by its own hash and id', async () => {
        const good = tmp();
        writePlugin(good, {
            extract:
                'export default { id: "demo", afterAssets: new Map([["demo-game", async () => {}]]) };',
        });
        expect([...(await load([good])).loaded.afterAssets.keys()]).toEqual(['demo-game']);
        const wrongId = tmp();
        writePlugin(wrongId, { extract: 'export default { id: "other" };' });
        expect((await load([wrongId])).lines.join('\n')).toMatch(/extractor code says it is other/);
    });

    /* Review fix: Node caches a module per URL, so an update or rollback that put new
     * after-assets code at the same path kept running the old code */
    it('loads after-assets code again when it changes at the same path', async () => {
        const root = tmp();
        const v1 =
            'export default { id: "demo", afterAssets: new Map([["demo-game", async () => {}]]) };';
        writePlugin(root, { extract: v1 });
        const first = await load([root]);
        const dir = first.loaded.plugins[0]?.dir ?? '';
        const v2 = 'export default { id: "demo", afterAssets: new Map() };';
        fs.writeFileSync(path.join(dir, 'extract.mjs'), v2);
        const file = path.join(dir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
        fs.writeFileSync(
            file,
            JSON.stringify({ ...manifest, extract: { file: 'extract.mjs', sha256: sha(v2) } }),
        );
        expect([...(await load([root])).loaded.afterAssets.keys()]).toEqual([]);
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
     * its code from the last; an alias could hide another plugin's game; any plugin could replace
     * another game's after-assets step. */
    it('refuses a plugin whose game id or alias another plugin already provides', async () => {
        const [a, b, c] = [tmp(), tmp(), tmp()];
        writePlugin(a, { id: 'first', aliases: ['dg'] });
        writePlugin(b, { id: 'same-game' });
        writePlugin(c, { id: 'alias-is-id', games: ['dg'], sourceGames: ['dg'] });
        const { ids, lines } = await load([a, b, c]);
        expect(ids).toEqual(['first']);
        expect(lines.join('\n')).toMatch(/refused same-game .*first already provides demo-game/);
        expect(lines.join('\n')).toMatch(/refused alias-is-id .*first already provides dg/);
    });

    it("refuses an after-assets step for a game that isn't the plugin's", async () => {
        const root = tmp();
        writePlugin(root, {
            extract:
                'export default { id: "demo", afterAssets: new Map([["other-game", async () => {}]]) };',
        });
        const { ids, lines } = await load([root]);
        expect(ids).toEqual([]);
        expect(lines.join('\n')).toMatch(/after-assets steps name other-game/);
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

    it('lists a plugin the player hid instead of loading it', async () => {
        const presets = tmp();
        writePlugin(presets, { id: 'shown', games: ['a'], sourceGames: ['a'] });
        writePlugin(presets, { id: 'hidden', games: ['b'], sourceGames: ['b'] });
        const loaded = await loadPlugins([presets], {
            coreVersion: '9.9.9',
            log: () => {},
            isHidden: c => c.manifest.id === 'hidden',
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
        const opts = { coreVersion: '9.9.9', log: () => {} };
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

    it("keeps an unchanged plugin's packs, registry, asset code and after-assets steps", async () => {
        const root = tmp();
        writePlugin(root, {
            id: 'kept',
            games: ['a'],
            sourceGames: ['a'],
            assets: 'globalThis.__gsAssets = { games: () => ["a"] };',
            extract:
                'export default { id: "kept", afterAssets: new Map([["a", async () => {}]]) };',
            registry: { 'games/a/manifest.json': gameManifest('a') },
        });
        const opts = { coreVersion: '9.9.9', log: () => {} };
        const first = await loadPlugins([root], opts);
        const pack = { id: 'a' } as GamePack;
        first.packs.push(pack);
        /* a fresh load of this folder would now fail: only reuse keeps its parts */
        const dir = first.plugins[0]?.dir ?? '';
        for (const f of ['live.js', 'assets.js', 'extract.mjs', 'registry'])
            fs.rmSync(path.join(dir, f), { recursive: true });
        const second = await loadPlugins([root], { ...opts, previous: first });
        expect(second.plugins.map(p => p.manifest.id)).toEqual(['kept']);
        expect(second.packs).toEqual([pack]);
        expect(second.registry).toEqual(first.registry);
        expect(second.assets.get('a')).toBe(first.assets.get('a'));
        expect(second.afterAssets.get('a')).toBe(first.afterAssets.get('a'));
        expect(second.registry.size + second.assets.size + second.afterAssets.size).toBe(3);
    });
});
