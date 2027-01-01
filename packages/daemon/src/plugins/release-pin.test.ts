import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PluginManifestSchema, SDK_API, type PluginManifest } from '@mabelguide/sdk';
import { posixHost } from '../game-folders/folder-host.js';
import { KNOWN_PLUGINS, type KnownEntry } from '../install/known-plugins.js';
import { loadPlugins } from './loader.js';
import { releasePinned } from './release-pin.js';

const sha = (data: string) => createHash('sha256').update(data).digest('hex');
const CODE = `globalThis.__gs = { describe: () => ${JSON.stringify(
    JSON.stringify({
        id: 'fake',
        packs: [],
        sources: [
            {
                gameId: 'g',
                stateSchemaVersion: 2,
                capabilities: [],
                supportedBuildIds: [],
                executableHints: [],
            },
        ],
    }),
)} };\n`;

const manifestOf = (code = CODE, version = '1.0.0'): PluginManifest =>
    PluginManifestSchema.parse({
        id: 'fake',
        name: 'Fake',
        version,
        sdkApi: SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: sha(code) },
        games: [{ id: 'g', title: 'G', inputs: [], builds: [] }],
    });

/* the release's own index entry for that manifest (what `tools/known-plugins-index` writes) */
const base = KNOWN_PLUGINS[0];
if (base === undefined) throw new Error('the core pins no plugin');
const knownFor = (manifest: PluginManifest): KnownEntry[] => [
    {
        ...base,
        id: manifest.id,
        version: manifest.version,
        manifest: PluginManifestSchema.parse(manifest),
    },
];

function writeFolder(root: string, manifest: PluginManifest, code = CODE): string {
    const dir = path.join(root, manifest.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'live.js'), code);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    return dir;
}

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
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-release-pin-'));
const load = (root: string, known: readonly KnownEntry[]) =>
    loadPlugins([root], { coreVersion: '9.9.9', log: () => {}, gameFolders: GAME_FOLDERS, known });

describe('WINGAME-02: the loaded plugin is the one this release pins', () => {
    it('WINGAME-02: a manifest equal to the release’s own, in any key order, is the pinned one', () => {
        const manifest = PluginManifestSchema.parse(manifestOf());
        const reordered = Object.fromEntries(Object.entries(manifest).reverse()) as PluginManifest;
        expect(releasePinned(manifest, knownFor(manifest))).toBe(true);
        expect(releasePinned(reordered, knownFor(manifest))).toBe(true);
    });

    it.each([
        ['a URL plugin under the listed id, with other code', manifestOf('// other\n' + CODE)],
        ['an older install of the same plugin', manifestOf(CODE, '0.9.0')],
        ['a newer install of the same plugin', manifestOf(CODE, '1.1.0')],
    ])('WINGAME-02: %s is not the pinned one', (_name, other) => {
        expect(releasePinned(other, knownFor(manifestOf()))).toBe(false);
    });

    it('PLUGINS-107: only the release’s own index decides: another version of a plugin is not the pinned one, whatever else is known of it', () => {
        const pin = manifestOf();
        expect(releasePinned(manifestOf(CODE, '1.1.0'), knownFor(pin))).toBe(false);
        expect(releasePinned(pin, knownFor(pin))).toBe(true);
        /* a third argument, which was once the signed list's entries, is no second place a pin comes from */
        const listed = knownFor(manifestOf(CODE, '1.1.0'));
        expect(
            Reflect.apply(releasePinned, undefined, [
                manifestOf(CODE, '1.1.0'),
                knownFor(pin),
                listed,
            ]),
        ).toBe(false);
    });

    it('WINGAME-02: a plugin the release does not list is not pinned', () => {
        expect(releasePinned(manifestOf(), [])).toBe(false);
    });

    it('WINGAME-02: a loaded source carries its plugin id when the loaded manifest is the release’s own', async () => {
        const root = tmp();
        const manifest = manifestOf();
        writeFolder(root, manifest);
        const { sources, refused } = await load(root, knownFor(manifest));
        expect(refused).toEqual([]);
        expect(sources.map(s => [s.pluginId, s.releasePinned])).toEqual([['fake', true]]);
    });

    it('WINGAME-02: a preset whose code was edited fails its hash and loads nothing', async () => {
        const root = tmp();
        const manifest = manifestOf();
        writeFolder(root, manifest);
        fs.appendFileSync(path.join(root, 'fake', 'live.js'), '// edited\n');
        const { sources, refused } = await load(root, knownFor(manifest));
        expect(sources).toEqual([]);
        expect(refused).toHaveLength(1);
    });

    it('WINGAME-02: a folder of MABEL_PLUGINS_DIR or MABEL_LOCAL_PLUGINS holding another build of a listed plugin loads, unpinned', async () => {
        const root = tmp();
        const other = manifestOf('// other\n' + CODE);
        writeFolder(root, other, '// other\n' + CODE);
        const { sources, refused } = await load(root, knownFor(manifestOf()));
        expect(refused).toEqual([]);
        expect(sources.map(s => s.releasePinned)).toEqual([false]);
    });

    it('WINGAME-02: a save that throws after the swap leaves a URL plugin beside an index record: a restart still opens nothing', async () => {
        /* the record says "index", the code on disk is a URL plugin's: the record is never asked */
        const root = tmp();
        const url = manifestOf('// from a URL\n' + CODE, '2.0.0');
        writeFolder(root, url, '// from a URL\n' + CODE);
        const { sources } = await load(root, knownFor(manifestOf()));
        expect(sources.map(s => s.releasePinned)).toEqual([false]);
    });

    it('WINGAME-02: the bytes of the live code that were hashed are the bytes that run: the file is read once', async () => {
        const root = tmp();
        const manifest = manifestOf();
        writeFolder(root, manifest);
        const reads = vi.spyOn(fs, 'readFileSync');
        try {
            await load(root, knownFor(manifest));
            const ofCode = reads.mock.calls.filter(([f]) => String(f).endsWith('live.js'));
            expect(ofCode).toHaveLength(1);
        } finally {
            reads.mockRestore();
        }
    });
});
