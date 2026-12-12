import { describe, expect, it } from 'vitest';
import {
    downloadInputName,
    downloadUrlProblem,
    isCoreInput,
    PluginManifestSchema,
} from './plugin-manifest.js';
import { homeFolderProblem } from './game-folders.js';

/* Review fix: a sandboxed plugin can read every file in a folder it offers and show it in what it
 * builds, so a manifest offering ~/.ssh or GameSlate's own folder would leak them. Since
 * 2026-12-12 (#17) only game folders may be offered at all. */
describe('homeFolderProblem', () => {
    it.each([
        '~/Games/ShipOfHarkinan',
        '~/ROMs/n64',
        '~/.local/share/chimera/content/n64',
        '~/.local/share/Steam/steamapps/common/Ultimate Doom/rerelease',
        '~/.steam/steam/steamapps/common/Ultimate Doom/rerelease',
        /* a library elsewhere may be one Steam lists: the daemon checks it against the vdf */
        '~/SteamLibrary/steamapps/common/Doom',
        '~/.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps/common/Doom',
    ])('SETTINGS-40: accepts a game folder: %s', folder => {
        expect(homeFolderProblem(folder)).toBeNull();
    });

    it.each([
        ['~', /starting with ~\//],
        ['~/', /starting with ~\//],
        ['/etc', /starting with ~\//],
        ['~/Games/../.ssh', /a resolved path/],
        ['~/.local/share/', /a resolved path/],
        ['~/Documents', /not a game folder/],
        ['~/.var/app/com.example.Port/data', /not a game folder/],
        ['~/Games/.secret', /hidden/],
        ['~/.ssh/steamapps/common/x', /SSH keys/],
        ['~/.ssh', /SSH keys/],
        ['~/.config/gameslate', /GameSlate's own/],
        ['~/.local/share/gameslate/local-assets', /GameSlate's own/],
        ['~/.local/share/Steam/userdata/steamapps/common/x', /Steam's settings/],
    ])('SETTINGS-40, SETTINGS-41: refuses %s', (folder, problem) => {
        expect(homeFolderProblem(folder)).toMatch(problem);
    });
});

const sha = 'a'.repeat(64);
const manifest = (over: Record<string, unknown> = {}, game: Record<string, unknown> = {}) => ({
    id: 'p',
    name: 'P',
    version: '1.0.0',
    sdkApi: 3,
    code: { file: 'live.js', sha256: sha },
    assets: { file: 'assets.js', sha256: sha },
    games: [{ id: 'a', title: 'A', ...game }],
    ...over,
});
const issues = (raw: unknown) => {
    const parsed = PluginManifestSchema.safeParse(raw);
    return parsed.success ? [] : parsed.error.issues.map(i => i.message);
};

/* "Closing the sandbox": no plugin code runs outside the sandbox, whoever built the plugin */
describe('the manifest', () => {
    it('refuses an extract module, and any other key it does not know', () => {
        expect(issues(manifest({ extract: { file: 'extract.mjs', sha256: sha } }))).toEqual([
            expect.stringMatching(/Unrecognized key.*extract/),
        ]);
        expect(issues(manifest())).toEqual([]);
    });

    it("refuses a game key it does not know, so a misspelt download isn't dropped", () => {
        const download = { id: 'source', url: 'https://example.com/a.tar.gz', sha256: sha };
        expect(issues(manifest({}, { download: [download] }))).toEqual([
            expect.stringMatching(/Unrecognized key.*download/),
        ]);
    });

    it('refuses an input key it does not know, so a partial source is never read as complete', () => {
        const rom = { label: 'ROM', folders: ['~/roms'] };
        expect(issues(manifest({}, { inputs: [{ ...rom, partial: true }] }))).toEqual([]);
        expect(issues(manifest({}, { inputs: [{ ...rom, partal: true }] }))).toEqual([
            expect.stringMatching(/Unrecognized key.*partal/),
        ]);
    });

    it('takes the file types an input takes, lower-case with their dot', () => {
        const rom = { label: 'ROM', folders: ['~/roms'] };
        expect(
            issues(manifest({}, { inputs: [{ ...rom, extensions: ['.z64', '.n64'] }] })),
        ).toEqual([]);
        for (const bad of [['z64'], ['.Z64'], []])
            expect(issues(manifest({}, { inputs: [{ ...rom, extensions: bad }] }))).not.toEqual([]);
    });

    it('takes downloads, each read as downloads/<id>', () => {
        const download = { id: 'soh-source', url: 'https://example.com/a.tar.gz', sha256: sha };
        const parsed = PluginManifestSchema.parse(manifest({}, { downloads: [download] }));
        expect(parsed.games[0]?.downloads).toEqual([download]);
        expect(PluginManifestSchema.parse(manifest()).games[0]?.downloads).toEqual([]);
    });

    it('refuses downloads without asset code, repeated ids and loose fields', () => {
        const download = { id: 'src', url: 'https://example.com/a.tgz', sha256: sha };
        expect(issues(manifest({ assets: undefined }, { downloads: [download] })).join()).toMatch(
            /needs assets/,
        );
        expect(issues(manifest({}, { downloads: [download, download] })).join()).toMatch(/unique/);
        expect(issues(manifest({}, { downloads: [{ ...download, sha256: 'ABC' }] }))).toHaveLength(
            1,
        );
        expect(issues(manifest({}, { downloads: [{ ...download, size: 1 }] }))).toHaveLength(1);
        const many = Array.from({ length: 21 }, (_, i) => ({ ...download, id: `d${i}` }));
        expect(issues(manifest({}, { downloads: many.slice(0, 20) }))).toEqual([]);
        expect(issues(manifest({}, { downloads: many }))).toHaveLength(1);
        const long = `https://example.com/${'a'.repeat(1981)}`;
        expect(issues(manifest({}, { downloads: [{ ...download, url: long }] }))).toHaveLength(1);
        expect(
            issues(manifest({}, { downloads: [{ ...download, url: long.slice(0, -1) }] })),
        ).toEqual([]);
    });

    it('takes the builds a game is read from, and leaves them out when not declared', () => {
        const builds = [{ id: 'CZLE.2', name: 'THE LEGEND OF ZELDA' }];
        expect(PluginManifestSchema.parse(manifest({}, { builds })).games[0]?.builds).toEqual(
            builds,
        );
        expect(PluginManifestSchema.parse(manifest()).games[0]?.builds).toBeUndefined();
    });

    it.each([
        [
            'a repeated build id',
            [
                { id: 'a', name: 'x' },
                { id: 'a', name: 'y' },
            ],
            /unique/,
        ],
        ['a build id with a separator', [{ id: 'a#b', name: 'x' }], /build id/],
        ['a name with a newline', [{ id: 'a', name: 'x\ny' }], /control/],
        ['an empty name', [{ id: 'a', name: '' }], /at least 1/],
        ['a loose field', [{ id: 'a', name: 'x', path: '/proc' }], /Unrecognized key/],
    ])('refuses %s', (_, builds, problem) => {
        expect(issues(manifest({}, { builds })).join()).toMatch(problem);
    });
});

/* "Closing the sandbox" item 3: modules pinned like code, a bounded number of capped memories */
describe("the manifest's WebAssembly", () => {
    const wasm = (file: string) => ({ file, sha256: sha });

    it('takes modules pinned by sha256', () => {
        expect(PluginManifestSchema.parse(manifest({ wasm: [wasm('a.wasm')] })).wasm).toEqual([
            wasm('a.wasm'),
        ]);
    });

    it.each([
        ['a file that is not .wasm', [wasm('a.js')], /\.wasm file/],
        ['a path', [wasm('../a.wasm')], /plain file name/],
        ['a file listed twice', [wasm('a.wasm'), wasm('a.wasm')], /listed once/],
        ['more than four', ['a', 'b', 'c', 'd', 'e'].map(f => wasm(`${f}.wasm`)), /at most 4/],
        ['a loose field', [{ ...wasm('a.wasm'), imports: [] }], /Unrecognized key/],
        ['a bad hash', [{ file: 'a.wasm', sha256: 'ABC' }], /sha256/],
    ])('refuses %s', (_, list, problem) => {
        expect(issues(manifest({ wasm: list })).join()).toMatch(problem);
    });
});

describe('downloadUrlProblem', () => {
    it('accepts an exact https URL', () => {
        expect(
            downloadUrlProblem(
                'https://codeload.github.com/HarbourMasters/Shipwright/tar.gz/0dc6989438d29513b960866539f63455701d296f',
            ),
        ).toBeNull();
    });

    it.each([
        ['not a url', /not a URL/],
        ['http://example.com/a', /https only/],
        ['https://user:pw@example.com/a', /credentials/],
        ['https://example.com/{build}.tgz', /no templates/],
        ['https://example.com/%7Bbuild%7D.tgz', /no templates/],
        ['https://EXAMPLE.com/a', /written exactly as https:\/\/example.com\/a/],
        ['https://example.com/a/../b', /written exactly/],
    ])('refuses %s', (url, problem) => {
        expect(downloadUrlProblem(url)).toMatch(problem);
    });
});

describe('isCoreInput', () => {
    it.each([
        ['registry/manifest.json', true],
        [downloadInputName('soh-source'), true],
        ['freedoom2.wad', false],
        ['mods/hd.o2r', false],
        ['registry/other.json', false],
        ['my-downloads/x.wad', false],
    ])('%s: %s', (name, core) => {
        expect(isCoreInput(name)).toBe(core);
    });
});
