import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { LIVE_FILES_SDK, PluginManifestSchema, SDK_API } from '../plugin-package/manifest.js';
import { inspectPlugin } from './inspect.js';
import { loadQuickJs } from './live-sandbox.js';
import { openGame, type OpenedGame } from './open-game.js';

/*
 * Opening a game of a plugin by game (GAMECODE-10, 11): the file that runs is the file that was
 * hashed, read once, and what it describes is that plugin, that game and the facts the manifest
 * holds.
 */

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const pack = (id: string, pinCategories?: object[]) => ({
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
        ...(pinCategories ? { pinCategories } : {}),
    },
});

const source = (gameId: string, over: Record<string, unknown> = {}) => ({
    gameId,
    stateSchemaVersion: 2,
    capabilities: [],
    supportedBuildIds: [['abc', { region: 'us' }]],
    executableHints: ['abc.exe'],
    ...over,
});

const describing = (d: object) =>
    `globalThis.__gs = { describe: () => ${JSON.stringify(JSON.stringify(d))} };\n`;

/** What a game's file describes when nothing is wrong. */
const GOOD = { id: 'p', packs: [pack('a')], sources: [source('a')] };

interface Opened {
    dir: string;
    manifest: ReturnType<typeof PluginManifestSchema.parse>;
}

/* A plugin of games a and b: a's manifest holds `GOOD`'s facts, and a.js holds `written`. */
function plugin(written: object = GOOD, hashed: string = describing(written)): Opened {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-open-game-'));
    fs.writeFileSync(path.join(dir, 'a.js'), describing(written));
    const bGame = { ...GOOD, packs: [pack('b')], sources: [source('b')] };
    fs.writeFileSync(path.join(dir, 'b.js'), describing(bGame));
    const game = (id: string, file: string, text: string) => ({
        id,
        title: id,
        builds: [{ id: 'abc', name: 'abc.exe', kind: 'program' }],
        live: {
            file,
            sha256: sha(text),
            sources: [source(id)],
            pinCategories: [],
        },
    });
    const manifest = PluginManifestSchema.parse({
        id: 'p',
        name: 'P',
        version: '1.0.0',
        sdkApi: SDK_API,
        minSdk: LIVE_FILES_SDK,
        games: [game('a', 'a.js', hashed), game('b', 'b.js', describing(bGame))],
    });
    return { dir, manifest };
}

const openOf = (
    dir: string,
    manifest: Opened['manifest'],
    gameId: string,
    options: Parameters<typeof openGame>[2],
) => openGame(quickJs, { dir, manifest, gameId }, options);

const opts = { log: () => undefined, now: () => 0 };

function opened(result: OpenedGame | string): OpenedGame {
    expect(typeof result).not.toBe('string');
    if (typeof result === 'string') throw new Error(result);
    return result;
}

describe('GAMECODE-11: what an opened file describes is that plugin, that game and the manifest facts', () => {
    it('GAMECODE-11: a file that describes what the manifest says opens, and only that game is in it', () => {
        const { dir, manifest } = plugin();
        const game = opened(openOf(dir, manifest, 'a', opts));
        expect(game.live.packs.map(p => p.id)).toEqual(['a']);
        expect(game.live.sources.map(s => s.gameId)).toEqual(['a']);
        game.dispose();
    });

    const changed = (over: Partial<typeof GOOD>) => ({ ...GOOD, ...over });
    const withSource = (over: Record<string, unknown>) => changed({ sources: [source('a', over)] });

    it.each<[string, object]>([
        ['another plugin', changed({ id: 'q' })],
        ["another game's pack", changed({ packs: [pack('b')] })],
        ['two packs', changed({ packs: [pack('a'), pack('b')] })],
        ['the same pack twice', changed({ packs: [pack('a'), pack('a')] })],
        ['no pack', changed({ packs: [] })],
        ['no source', changed({ sources: [] })],
        ['a second source', changed({ sources: [source('a'), source('a')] })],
        ["another game's source", changed({ sources: [source('b')] })],
        ['another state schema', withSource({ stateSchemaVersion: 3 })],
        ['another capability', withSource({ capabilities: ['location'] })],
        ['another build region', withSource({ supportedBuildIds: [['abc', { region: 'eu' }]] })],
        ['another build', withSource({ supportedBuildIds: [['abd', { region: 'us' }]] })],
        ['another program hint', withSource({ executableHints: ['other.exe'] })],
        ['a wrapper that may omit', withSource({ wrapperMayOmit: { counters: ['x'] } })],
        [
            'an unsupported program',
            withSource({ unsupportedExecutables: [{ executable: 'x.exe', reason: 'no' }] }),
        ],
        [
            'a pin category',
            changed({
                packs: [pack('a', [{ id: 'c', label: 'C', shownByDefault: true }])],
            }),
        ],
    ])('GAMECODE-11: %s is refused, and the other game opens', (_name, written) => {
        const { dir, manifest } = plugin(written);
        const result = openOf(dir, manifest, 'a', opts);
        expect(typeof result).toBe('string');
        /* refused for what it describes, not for a hash: the manifest holds this file's hash */
        expect(result).not.toMatch(/hash/);
        opened(openOf(dir, manifest, 'b', opts)).dispose();
    });

    it('GAMECODE-11: the reason names the game and carries nothing the plugin wrote', () => {
        const { dir, manifest } = plugin(changed({ id: 'secret-token-123' }));
        const result = openOf(dir, manifest, 'a', opts);
        expect(result).toMatch(/^a: /);
        expect(result).not.toContain('secret-token-123');
    });

    it("GAMECODE-11: a source reading a build the game's manifest doesn't list is refused", () => {
        const { dir, manifest } = plugin();
        const [first, ...rest] = manifest.games;
        if (first === undefined) throw new Error('no game');
        const builds = [{ id: 'other', name: 'other.exe', kind: 'program' as const }];
        const unlisted = { ...manifest, games: [{ ...first, builds }, ...rest] };
        expect(openOf(dir, unlisted, 'a', opts)).toMatch(/builds its manifest doesn't list/);
    });
});

describe('GAMECODE-10: the bytes that are hashed at the open are the bytes that run', () => {
    it('GAMECODE-10: a file replaced since the start is refused', () => {
        const { dir, manifest } = plugin();
        fs.writeFileSync(path.join(dir, 'a.js'), describing({ ...GOOD, packs: [pack('b')] }));
        const result = openOf(dir, manifest, 'a', opts);
        expect(result).toMatch(/a\.js doesn't match its hash/);
    });

    it('GAMECODE-10: a file removed since the start is refused', () => {
        const { dir, manifest } = plugin();
        fs.rmSync(path.join(dir, 'a.js'));
        expect(openOf(dir, manifest, 'a', opts)).toMatch(/a\.js is missing/);
    });

    it('GAMECODE-10: a file replaced during the read still runs the bytes that were hashed, read once', () => {
        const { dir, manifest } = plugin();
        const file = path.join(dir, 'a.js');
        let reads = 0;
        const readFile = (name: string): Uint8Array => {
            reads++;
            const bytes = fs.readFileSync(name);
            /* the swap lands as the read returns: a second read would find another game's file */
            fs.writeFileSync(file, describing({ ...GOOD, packs: [pack('b')] }));
            return bytes;
        };
        const game = opened(openOf(dir, manifest, 'a', { ...opts, readFile }));
        expect(reads).toBe(1);
        expect(game.live.packs.map(p => p.id)).toEqual(['a']);
        game.dispose();
    });
});

describe('a plugin by game is not loaded whole (the seam: the loader opens games in the next change)', () => {
    it('inspecting it as one file refuses it, so no half of it runs', () => {
        const { dir, manifest } = plugin();
        const result = inspectPlugin(quickJs, dir, manifest, {
            coreVersion: '1.0.0',
            log: () => undefined,
        });
        expect(typeof result).toBe('string');
    });
});
