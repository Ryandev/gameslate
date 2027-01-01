import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildPlugin } from '../../build/build-plugin.mjs';
import { PluginManifestSchema } from '../plugin-package/manifest.js';
import { describeBuiltGames } from './describe-built-games.js';
import { loadQuickJs } from './live-sandbox.js';
import { openGame } from './open-game.js';
import { sizeCap } from './testing/size-cap.js';

/*
 * `mabel-plugin build` of a plugin by game (GAMECODE-30 to 36): a made-up plugin of two games, built
 * into a temporary folder like live-bundle.test.ts builds its plugins. A bundle with esbuild each, so
 * past vitest's 5 s in a loaded full check: the budget isn't what these test.
 */
const BUILD_BUDGET_MS = 60_000;
const ROOT = path.resolve(__dirname, '../../../..');
const alias = {
    '@mabelguide/sdk/plugin': path.join(ROOT, 'packages/sdk/src/plugin/index.ts'),
    '@mabelguide/sdk': path.join(ROOT, 'packages/sdk/src/index.ts'),
};
const lines = (...l: string[]) => l.join('\n');
const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

/* a game's own code: `own` appears in this game's file and no other's */
function gameCode(id: string, own: string, over: { plugin?: string; pins?: string } = {}) {
    return lines(
        "import { themeFromSeeds, type GamePack } from '@mabelguide/sdk';",
        "import type { PluginModule } from '@mabelguide/sdk/plugin';",
        "import { SHARED_TEXT } from '../shared';",
        `const pack: GamePack = { id: '${id}', title: '${id}', world: { unitsPerMeter: 1 },`,
        "    theme: themeFromSeeds({ base: '#101826', accent: '#f2b84b', page: ['#b4c4e0', '#7a8eb4'] }),",
        '    catalogue: { items: [], counters: [], flagSets: [], inventoryLayouts: [], missions: [],',
        `        collectibles: [], reference: [], chips: [], pinRules: [], ${over.pins ?? ''} },`,
        `    describeState: () => [SHARED_TEXT, '${own}'] };`,
        'const source = (hint: string) => ({',
        `    gameId: '${id}', stateSchemaVersion: 2, capabilities: [],`,
        "    supportedBuildIds: new Map([['abc', { region: 'us' }]]), executableHints: [hint],",
        '    createSession: () => null });',
        `const plugin: PluginModule = { id: '${over.plugin ?? 'demo'}', packs: [pack],`,
        `    sources: [source('${id}.exe')${id === 'a' ? ", source('a2.exe')" : ''}] };`,
        'export default plugin;',
    );
}

const PINS = lines(
    'pinCategories: [',
    "    { id: 'chests', label: 'Chests', shownByDefault: true },",
    "    { id: 'keys', label: 'Keys', shownByDefault: false },",
    '],',
);

const MANIFEST = {
    id: 'demo',
    name: 'Demo',
    version: '0.1.0',
    sdkApi: 5,
    minSdk: '0.63.0',
    games: ['a', 'b'].map(id => ({
        id,
        title: id,
        builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
    })),
};

function plugin(files: Record<string, string> = {}, manifest: object = MANIFEST) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-by-game-'));
    const src = path.join(root, 'plugin');
    fs.mkdirSync(path.join(src, 'live'), { recursive: true });
    fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify(manifest));
    fs.writeFileSync(path.join(src, 'shared.ts'), "export const SHARED_TEXT = 'shared-by-both';");
    fs.writeFileSync(path.join(src, 'live/a.ts'), gameCode('a', 'only-in-game-a', { pins: PINS }));
    fs.writeFileSync(path.join(src, 'live/b.ts'), gameCode('b', 'only-in-game-b'));
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(src, file)), { recursive: true });
        fs.writeFileSync(path.join(src, file), text);
    }
    return { root, src, out: path.join(root, 'dist') };
}

const build = (p: { src: string; out: string }) =>
    buildPlugin({
        srcDir: p.src,
        outDir: p.out,
        testedWith: ['2.3.0'],
        alias,
        describeGames: describeBuiltGames,
    });

const read = (p: { out: string }, file: string) => fs.readFileSync(path.join(p.out, file), 'utf8');

describe('a plugin by game builds a file for each game', { timeout: BUILD_BUDGET_MS }, () => {
    it('GAMECODE-30: writes live-<id>.js for each game, and no code or live.js', async () => {
        const p = plugin();
        const built = await build(p);
        expect(fs.readdirSync(p.out).sort()).toEqual([
            'THIRD_PARTY_LICENSES.txt',
            'live-a.js',
            'live-b.js',
            'manifest.json',
        ]);
        const manifest: Record<string, unknown> = JSON.parse(read(p, 'manifest.json'));
        expect(manifest).not.toHaveProperty('code');
        expect(built).not.toHaveProperty('code');
        expect(PluginManifestSchema.parse(manifest).games.map(g => g.live?.file)).toEqual([
            'live-a.js',
            'live-b.js',
        ]);
    });

    it('GAMECODE-30: refuses live.ts beside live/, and a live/ that does not match the games', async () => {
        const both = plugin({ 'live.ts': 'export default {};' });
        await expect(build(both)).rejects.toThrow(/live\.ts or a live\/ folder of games, not both/);

        const lacking = plugin();
        fs.rmSync(path.join(lacking.src, 'live/b.ts'));
        await expect(build(lacking)).rejects.toThrow(
            /no live\/<id>\.ts for b; no game in the manifest for none/,
        );

        const extra = plugin({ 'live/c.ts': gameCode('c', 'only-in-game-c') });
        await expect(build(extra)).rejects.toThrow(/no game in the manifest for c/);
    });

    it('GAMECODE-30: refuses a manifest with no minSdk that opens game files (GAMECODE-04)', async () => {
        const { minSdk: _none, ...without } = MANIFEST;
        await expect(build(plugin({}, without))).rejects.toThrow(/minSdk 0\.63\.0 or later/);
    });

    it('GAMECODE-31: each file holds its own game’s code, and what both import is in both', async () => {
        const p = plugin();
        await build(p);
        const [a, b] = [read(p, 'live-a.js'), read(p, 'live-b.js')];
        expect(a).toContain('only-in-game-a');
        expect(a).not.toContain('only-in-game-b');
        expect(b).toContain('only-in-game-b');
        expect(b).not.toContain('only-in-game-a');
        expect(a).toContain('shared-by-both');
        expect(b).toContain('shared-by-both');
        /* a file that loaded another would name it, or import at all */
        expect(`${a}${b}`).not.toMatch(/\bimport\s*\(|\brequire\s*\(|live-[ab]\.js/);
    });

    it('GAMECODE-32: a game’s file holds the small guest and no zod', async () => {
        const p = plugin();
        await build(p);
        for (const file of ['live-a.js', 'live-b.js']) {
            const text = read(p, file);
            expect(Buffer.byteLength(text)).toBeLessThan(sizeCap(text, 40_000));
            expect(text).not.toMatch(/ZodError|ZodType|zod\//);
            expect(text).toContain('readSandboxMemoryInfo');
        }
    });

    it('GAMECODE-34: a game’s live is its file’s name and hash and what the file describes', async () => {
        const p = plugin();
        await build(p);
        const manifest = PluginManifestSchema.parse(JSON.parse(read(p, 'manifest.json')));
        const [a, b] = manifest.games;
        for (const [game, file] of [
            [a, 'live-a.js'],
            [b, 'live-b.js'],
        ] as const) {
            expect(game?.live?.file).toBe(file);
            expect(game?.live?.sha256).toBe(sha(fs.readFileSync(path.join(p.out, file))));
        }
        expect(a?.live?.sources.map(s => s.executableHints)).toEqual([['a.exe'], ['a2.exe']]);
        expect(a?.live?.pinCategories.map(c => c.id)).toEqual(['chests', 'keys']);
        expect(b?.live?.sources.map(s => s.executableHints)).toEqual([['b.exe']]);
        expect(b?.live?.pinCategories).toEqual([]);
    });

    it('GAMECODE-34: a file that describes another plugin or another game fails the build, naming the game', async () => {
        const otherPlugin = plugin({
            'live/b.ts': gameCode('b', 'only-in-game-b', { plugin: 'other' }),
        });
        await expect(build(otherPlugin)).rejects.toThrow(/b: its file describes another plugin/);
        const otherSources = plugin({ 'live/b.ts': gameCode('a', 'only-in-game-b') });
        await expect(build(otherSources)).rejects.toThrow(
            /b: b's live file has sources for another game/,
        );
        const otherPack = plugin({
            'live/b.ts': gameCode('b', 'only-in-game-b').replace(
                "{ id: 'b', title",
                "{ id: 'a', title",
            ),
        });
        await expect(build(otherPack)).rejects.toThrow(/b: its file describes another game's pack/);
    });

    it('GAMECODE-35: building an unchanged plugin again writes the same files and manifest', async () => {
        const p = plugin();
        await build(p);
        const first = fs
            .readdirSync(p.out)
            .map(f => [f, sha(fs.readFileSync(path.join(p.out, f)))]);
        await build(p);
        const second = fs
            .readdirSync(p.out)
            .map(f => [f, sha(fs.readFileSync(path.join(p.out, f)))]);
        expect(second).toEqual(first);
    });

    it('GAMECODE-36: the real openGame opens one game of what was built, and describes its pack', async () => {
        const p = plugin();
        await build(p);
        const manifest = PluginManifestSchema.parse(JSON.parse(read(p, 'manifest.json')));
        const opened = openGame(
            quickJs,
            { dir: p.out, manifest, gameId: 'b' },
            { log: () => undefined, now: () => 0 },
        );
        expect(typeof opened).not.toBe('string');
        if (typeof opened === 'string') throw new Error(opened);
        try {
            expect(opened.live.packs.map(pack => pack.id)).toEqual(['b']);
            expect(opened.live.sources.map(s => s.gameId)).toEqual(['b']);
            expect(opened.live.packs[0]?.title).toBe('b');
        } finally {
            opened.dispose();
        }
    });
});

describe(
    'GAMECODE-33: a plugin with no live/ folder builds as before',
    { timeout: BUILD_BUDGET_MS },
    () => {
        it('GAMECODE-33: writes live.js and a manifest with code, and asks for no facts', async () => {
            const p = plugin();
            fs.rmSync(path.join(p.src, 'live'), { recursive: true });
            fs.writeFileSync(
                path.join(p.src, 'live.ts'),
                gameCode('a', 'only-in-game-a').replace("'../shared'", "'./shared'"),
            );
            const built = await buildPlugin({
                srcDir: p.src,
                outDir: p.out,
                testedWith: ['2.3.0'],
                alias,
                describeGames: () => {
                    throw new Error('a one-file plugin asks for no facts');
                },
            });
            expect(fs.readdirSync(p.out).sort()).toEqual([
                'THIRD_PARTY_LICENSES.txt',
                'live.js',
                'manifest.json',
            ]);
            expect(built.code).toEqual({
                file: 'live.js',
                sha256: sha(fs.readFileSync(path.join(p.out, 'live.js'))),
            });
            expect(JSON.stringify(built.games)).not.toContain('"live"');
        });

        it('GAMECODE-33: a plain file called live is not a folder of games', async () => {
            const p = plugin();
            fs.rmSync(path.join(p.src, 'live'), { recursive: true });
            fs.writeFileSync(path.join(p.src, 'live'), 'notes');
            fs.writeFileSync(
                path.join(p.src, 'live.ts'),
                gameCode('a', 'only-in-game-a').replace("'../shared'", "'./shared'"),
            );
            const built = await buildPlugin({
                srcDir: p.src,
                outDir: p.out,
                testedWith: ['2.3.0'],
                alias,
                describeGames: () => {
                    throw new Error('a one-file plugin asks for no facts');
                },
            });
            expect(built.code).toEqual({
                file: 'live.js',
                sha256: sha(fs.readFileSync(path.join(p.out, 'live.js'))),
            });
        });
    },
);
