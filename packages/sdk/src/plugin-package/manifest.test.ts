import { describe, expect, it } from 'vitest';
import { filePatternProblem, MAX_FILE_PATTERN_NAME, MAX_FOLDER_CHARS } from './files.js';
import {
    buildPin,
    SDK_API,
    dataFolderEnvProblem,
    downloadInputName,
    downloadUrlProblem,
    isCoreInput,
    BUILD_VERSION_SDK,
    FILES_SDK,
    NO_EVERY_FILE_SDK,
    GAME_CODE_SDK,
    SHA1S_SDK,
    MAPS_SINCE_SDK,
    MIN_SDK_FLOOR,
} from './manifest.js';
import { PluginManifestSchema } from './manifest-schema.js';
import { DISC_REGION_SDK } from './disc-regions.js';
import { SDK_VERSION } from './min-sdk.js';
import { compareVersions } from './permissions-schema.js';
import { homeFolderProblem } from '../game-folders.js';

/* Review fix: a sandboxed plugin can read every file in a folder it offers and show it in what it
 * builds, so a manifest offering ~/.ssh or Mabel's own folder would leak them. Since
 * 2026-12-12 (#17) only game folders may be offered at all. */
describe('homeFolderProblem', () => {
    it.each([
        '~/Games/ShipOfHarkinan',
        '~/ROMs/n64',
        '~/.local/share/chimera/content/n64',
        '~/.local/share/soh',
        '~/.local/share/soh/mods',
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
        /* SETTINGS-142: Ship of Harkinian's folder alone, no hidden folder below it */
        ['~/.local/share/soh/.cache', /hidden/],
        ['~/.local/share/soh/mods/.git', /hidden/],
        ['~/.local/share/soh2', /not a game folder/],
        ['~/.local/share/applications', /not a game folder/],
        ['~/.ssh/steamapps/common/x', /SSH keys/],
        ['~/.ssh', /SSH keys/],
        ['~/.config/mabel', /Mabel's own/],
        ['~/.local/share/mabel/local-assets', /Mabel's own/],
        ['~/.local/share/Steam/userdata/steamapps/common/x', /Steam's settings/],
    ])('SETTINGS-40, SETTINGS-41: refuses %s', (folder, problem) => {
        expect(homeFolderProblem(folder)).toMatch(problem);
    });
});

/* Security audit 2026-12-12, M1: the finding's examples (written against the rule before #17)
 * and the other secret stores it names, each refused as a manifest folder. #17's allow-list
 * (SETTINGS-40, 41) already refused them all; this pins it for SETTINGS-52. */
describe('homeFolderProblem: the M1 secret stores', () => {
    it.each([
        ['~/.steam/steam/config', /Steam's settings/],
        ['~/.local/share/Steam/config', /Steam's settings/],
        ['~/.local/share/Steam/userdata/12345/config', /Steam's settings/],
        ['~/.var/app/com.valvesoftware.Steam/.local/share/Steam/userdata/1/config', /Steam's/],
        ['~/.local/share/keyrings', /your keyrings/],
        ['~/.gnupg', /GnuPG keys/],
        ['~/.ssh', /SSH keys/],
        ['~/.var/app/com.google.Chrome/config/google-chrome/Default', /web browser's profile/],
        ['~/.var/app/org.signal.Signal/config', /not a game folder/],
        ['~/.var/app/org.signal.Signal/.local', /not a game folder/],
        ['~/.mozilla', /web browser's profile/],
        ['~/.config/google-chrome', /web browser's profile/],
        ['~/.config/Signal', /not a game folder/],
        ['~/Documents', /not a game folder/],
        ['~/Downloads', /not a game folder/],
        ['~/Desktop', /not a game folder/],
        ['~/Pictures', /not a game folder/],
    ])('SETTINGS-40, SETTINGS-41, SETTINGS-52: refuses %s', (folder, problem) => {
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

    it.each([
        ['SHIP_HOME', true],
        ['A', true],
        ['/home/user/x', false],
        ['ship_home', false],
        ['SHIP HOME', false],
        ['1SHIP', false],
        ['A'.repeat(65), false],
    ])('GAMEDIR-01: a game names its data folder by a variable name only: %s', (name, ok) => {
        expect(issues(manifest({}, { dataFolderEnv: name })).length === 0).toBe(ok);
    });

    it.each([
        'HOME',
        'USER',
        'PATH',
        'PWD',
        'XDG_DATA_HOME',
        'XDG_CONFIG_DIRS',
        'TMPDIR',
        'TMP',
        'TEMP',
        'LD_LIBRARY_PATH',
        'APPDIR',
        'USERPROFILE',
        'HOMEPATH',
        'HOMEDRIVE',
        'ALLUSERSPROFILE',
        'GNUPGHOME',
        'API_TOKEN',
        'STEAM_KEY',
        'SSH_AUTH_SOCK',
        'MY_SECRET_DIR',
        'DB_PASSWORD',
        'GAME_PASSWD',
        'SESSION_DIR',
    ])('GAMEDIR-14: a game may not name %s for its data folder', name => {
        expect(issues(manifest({}, { dataFolderEnv: name }))).toEqual([
            expect.stringMatching(/own places|secret/),
        ]);
        expect(dataFolderEnvProblem(name)).not.toBeNull();
    });

    it.each(['SHIP_HOME', 'SOH_DATA_DIR', 'GAME_ROOT', 'HOMEBREW_DIR'])(
        'GAMEDIR-14: %s is a name a game may use',
        name => {
            expect(dataFolderEnvProblem(name)).toBeNull();
        },
    );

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

    it('FILES-01, FILES-02: takes the files an input declares, and refuses a pattern outside the subset', () => {
        const rom = { label: 'ROM', folders: ['~/Games/soh'] };
        const files = ['shipofharkinian.json', '*.o2r', 'mods/*.o2r'];
        const top = { minSdk: FILES_SDK };
        const parsed = PluginManifestSchema.parse(manifest(top, { inputs: [{ ...rom, files }] }));
        expect(parsed.games[0]?.inputs[0]?.files).toEqual(files);
        expect(issues(manifest(top, { inputs: [{ ...rom, files: ['mods/deep/*.o2r'] }] }))).toEqual(
            [expect.stringContaining('mods/deep/*.o2r: reaches more than one folder down')],
        );
        expect(issues(manifest(top, { inputs: [{ ...rom, files: [] }] }))).not.toEqual([]);
        const many = Array.from({ length: 21 }, (_, i) => `f${i}.bin`);
        expect(issues(manifest(top, { inputs: [{ ...rom, files: many }] }))).not.toEqual([]);
        expect(issues(manifest(top, { inputs: [{ ...rom, files: many.slice(0, 20) }] }))).toEqual(
            [],
        );
    });

    it('FILES-12: this core reads files, so its sdk is at least the one they need', () => {
        expect(compareVersions(FILES_SDK, SDK_VERSION)).toBeLessThanOrEqual(0);
        /* the release that first reads them, newer than any core minSdk can name without them */
        expect(FILES_SDK).toBe('0.15.0');
        expect(compareVersions(MIN_SDK_FLOOR, FILES_SDK)).toBe(-1);
    });

    it('FILES-12: a plugin listing its files declares the sdk that reads them', () => {
        const inputs = [{ label: 'Port', folders: ['~/Games/soh'], files: ['*.o2r'] }];
        expect(issues(manifest({}, { inputs }))).toEqual([
            expect.stringContaining(`needs minSdk ${FILES_SDK}`),
        ]);
        expect(issues(manifest({ minSdk: '0.14.0' }, { inputs }))).toEqual([
            expect.stringContaining(`needs minSdk ${FILES_SDK}`),
        ]);
        expect(issues(manifest({ minSdk: FILES_SDK }, { inputs }))).toEqual([]);
        expect(issues(manifest({ minSdk: '1.0.0' }, { inputs }))).toEqual([]);
    });

    it("SHELL-34: a plugin labelling a build with its game's version declares the sdk that reads it", () => {
        expect(BUILD_VERSION_SDK).toBe('0.31.0');
        expect(compareVersions(MIN_SDK_FLOOR, BUILD_VERSION_SDK)).toBe(-1);
        const builds = [{ id: 'b', name: 'n', kind: 'program', version: '9.1.2' }];
        const needs = [expect.stringContaining(`needs minSdk ${BUILD_VERSION_SDK}`)];
        expect(issues(manifest({}, { builds }))).toEqual(needs);
        expect(issues(manifest({ minSdk: FILES_SDK }, { builds }))).toEqual(needs);
        expect(issues(manifest({ minSdk: '0.27.0' }, { builds }))).toEqual(needs);
        expect(issues(manifest({ minSdk: BUILD_VERSION_SDK }, { builds }))).toEqual([]);
        /* a build with no label needs nothing of the sdk */
        expect(issues(manifest({}, { builds: [{ id: 'b', name: 'n', kind: 'program' }] }))).toEqual(
            [],
        );
    });

    it('SETTINGS-154: mapsSince is a plain version, not later than the plugin, with the sdk that reads it', () => {
        expect(MAPS_SINCE_SDK).toBe('0.44.0');
        const ok = { minSdk: MAPS_SINCE_SDK };
        expect(issues(manifest(ok, { mapsSince: '0.9.0' }))).toEqual([]);
        expect(issues(manifest(ok, { mapsSince: '1.0.0' }))).toEqual([]);
        expect(issues(manifest(ok, { mapsSince: '1.0.1' }))).toEqual([
            expect.stringContaining('later than the plugin'),
        ]);
        for (const bad of ['1.0', 'latest', '1.0.0-rc1', '<b>1.0.0</b>', '1.0.0\n'])
            expect(issues(manifest(ok, { mapsSince: bad }))).toEqual([
                expect.stringContaining('major.minor.patch'),
            ]);
        const needs = [expect.stringContaining(`needs minSdk ${MAPS_SINCE_SDK}`)];
        expect(issues(manifest({}, { mapsSince: '0.9.0' }))).toEqual(needs);
        expect(issues(manifest({ minSdk: '0.43.0' }, { mapsSince: '0.9.0' }))).toEqual(needs);
        /* a game saying nothing of it needs nothing of the sdk */
        expect(issues(manifest())).toEqual([]);
    });

    it('DISC-24: a game lists other regions by serial, from a fixed list of regions, with the sdk that reads them', () => {
        expect(DISC_REGION_SDK).toBe('0.62.0');
        const ok = { minSdk: DISC_REGION_SDK };
        const lists = {
            region: 'US',
            otherRegions: [{ region: 'Europe', serials: ['SLES-00001', 'SLES-00002'] }],
        };
        expect(issues(manifest(ok, lists))).toEqual([]);
        const needs = [expect.stringContaining(`needs minSdk ${DISC_REGION_SDK}`)];
        expect(issues(manifest({}, lists))).toEqual(needs);
        expect(issues(manifest({ minSdk: '0.61.0' }, lists))).toEqual(needs);
        /* a region nobody listed, a free-text one, a bad serial, none, or the same twice */
        const bad = (otherRegions: unknown) =>
            issues(manifest(ok, { region: 'US', otherRegions })).length;
        expect(bad([{ region: 'Mars', serials: ['SLES-00001'] }])).toBeGreaterThan(0);
        expect(bad([{ region: 'Europe', serials: ['<b>x</b>'] }])).toBeGreaterThan(0);
        expect(bad([{ region: 'Europe', serials: [] }])).toBeGreaterThan(0);
        expect(
            bad([
                { region: 'Europe', serials: ['A-1'] },
                { region: 'Europe', serials: ['A-2'] },
            ]),
        ).toBeGreaterThan(0);
        /* the region it reads is named when others are, and is not one of the others */
        expect(
            issues(manifest(ok, { otherRegions: [{ region: 'Europe', serials: ['SLES-00001'] }] })),
        ).toEqual([expect.stringContaining('the region it reads')]);
        expect(
            issues(
                manifest(ok, {
                    region: 'Europe',
                    otherRegions: [{ region: 'Europe', serials: ['SLES-00001'] }],
                }),
            ),
        ).toEqual([expect.stringContaining('the region it reads')]);
    });

    it.each([
        '~/Games/a\tb',
        '~/Games/a\nb',
        '~/Games/a\u202eb',
        '~/Games/a\u200bb',
        '~/Games/a\u2028b',
    ])(
        'FILES-05: refuses a folder holding a control, format or separator character (%j)',
        folder => {
            expect(issues(manifest({}, { inputs: [{ label: 'L', folders: [folder] }] }))).toEqual([
                expect.stringContaining('control, format or line-break'),
            ]);
        },
    );

    /* a Hangul filler, a combining grapheme joiner, a variation selector: drawn as nothing */
    it.each(['~/Games/a\u3164', '~/Games/a\u034fb', '~/Games/a\ufe0fb'])(
        "FILES-42: refuses a folder holding a character that isn't drawn (%j)",
        folder => {
            expect(issues(manifest({}, { inputs: [{ label: 'L', folders: [folder] }] }))).toEqual([
                expect.stringContaining("isn't drawn"),
            ]);
            const plain = { label: 'L', folders: ['~/Games/ab', '~/Games/ポケモン é'] };
            expect(issues(manifest({}, { inputs: [plain] }))).toEqual([]);
        },
    );

    /* what the player's yes carries back must fit what the daemon takes (FILES-07, 08) */
    it('FILES-07: refuses a folder, a subfolder or a count of pairs past what a yes carries', () => {
        const at = (folder: string) => ({ label: 'L', folders: [folder] });
        const long = `~/Games/${'a'.repeat(MAX_FOLDER_CHARS)}`;
        expect(issues(manifest({}, { inputs: [at(long)] })).join()).toMatch(/200/);
        expect(issues(manifest({}, { inputs: [at(long.slice(0, MAX_FOLDER_CHARS))] }))).toEqual([]);
        const sub = 'b'.repeat(MAX_FILE_PATTERN_NAME + 1);
        expect(
            issues(manifest({}, { inputs: [{ ...at('~/Games/g'), subfolders: [sub] }] })).join(),
        ).toMatch(/64/);
        expect(filePatternProblem(`${sub}/*.o2r`)).toMatch(/folder is longer/);
        const folders = Array.from({ length: 20 }, (_, i) => `~/Games/g${i}`);
        const extensions = Array.from({ length: 20 }, (_, i) => `.e${i}`);
        const wide = { label: 'L', folders, extensions, subfolders: ['a'] };
        expect(issues(manifest({}, { inputs: [wide] })).join()).toMatch(/more than 500/);
        expect(issues(manifest({}, { inputs: [{ ...wide, subfolders: undefined }] }))).toEqual([]);
    });

    it('FILES-12: refuses files beside subfolders or extensions', () => {
        const rom = { label: 'ROM', folders: ['~/Games/soh'], files: ['*.o2r'] };
        for (const old of [{ subfolders: ['mods'] }, { extensions: ['.o2r'] }])
            expect(
                issues(manifest({ minSdk: FILES_SDK }, { inputs: [{ ...rom, ...old }] })),
            ).toEqual([expect.stringContaining('not both')]);
    });

    describe('#1182: no "every file" for a manifest made for the sdk that refuses it', () => {
        const rom = { label: 'ROM', folders: ['~/Games/soh'] };
        const top = { minSdk: NO_EVERY_FILE_SDK };

        it.each(['*', 'Bin64/*', '*/*', '*.*', '*_*', 'Bin64/*-*'])(
            'FILES-45: refuses the pattern %s, naming it',
            pattern => {
                expect(
                    issues(manifest(top, { inputs: [{ ...rom, files: ['*.pak', pattern] }] })),
                ).toEqual([expect.stringContaining(`${pattern}: names no kind of file`)]);
            },
        );

        it.each(['level*', '*.pak', 'Bin64/*.pak', '*/*.pak', 'a*b', 'x.json'])(
            'FILES-45: allows %s, which names a start, an end or a file',
            pattern => {
                expect(issues(manifest(top, { inputs: [{ ...rom, files: [pattern] }] }))).toEqual(
                    [],
                );
            },
        );

        it.each([
            ['no files and no extensions', {}],
            ['subfolders only', { subfolders: ['Bin64'] }],
        ])('FILES-46: refuses a location with %s', (_, extra) => {
            expect(issues(manifest(top, { inputs: [{ ...rom, ...extra }] }))).toEqual([
                expect.stringContaining('names neither files nor extensions'),
            ]);
        });

        it('FILES-46: a location with extensions is allowed', () => {
            expect(issues(manifest(top, { inputs: [{ ...rom, extensions: ['.z64'] }] }))).toEqual(
                [],
            );
        });

        it.each([{}, { minSdk: FILES_SDK }, { minSdk: '0.61.0' }])(
            'FILES-47: a manifest for an older sdk (%j) with such a pattern or location still loads',
            old => {
                const every = { ...rom, files: ['*', 'Bin64/*', '*/*'] };
                expect(
                    issues(manifest({ minSdk: FILES_SDK, ...old }, { inputs: [every] })),
                ).toEqual([]);
                expect(issues(manifest(old, { inputs: [rom] }))).toEqual([]);
            },
        );

        it('FILES-45: the sdk that refuses it is the one after 0.61.0, which no pinned plugin names', () => {
            expect(NO_EVERY_FILE_SDK).toBe('0.62.0');
        });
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
        const builds = [{ id: 'CZLE.2', name: 'THE LEGEND OF ZELDA', kind: 'program' }];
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

/* SETTINGS-48, 48: contract 5 builds say their kind and an image its sha1; contract 4's can't */
describe("the manifest's build kinds", () => {
    const sha1 = 'b'.repeat(40);
    const program = { id: 'abc', name: 'a.elf', kind: 'program' };
    const image = { id: 'CZLE.2', name: 'ZELDA', kind: 'image', sha1 };

    it('SETTINGS-48: takes a program and an image pinned by its sha1 at contract 5', () => {
        const parsed = PluginManifestSchema.parse(
            manifest({ sdkApi: 5 }, { builds: [program, image] }),
        );
        expect(parsed.games[0]?.builds?.map(buildPin)).toEqual([
            { kind: 'program' },
            { kind: 'image', sha1s: [sha1] },
        ]);
    });

    it.each([
        ['a build without its kind', [{ id: 'abc', name: 'a.elf' }], /doesn't say its kind/],
        ['an image without its sha1', [{ ...image, sha1: undefined }], /pinned by its sha1/],
        ['a program with a sha1', [{ ...program, sha1 }], /only an image build has a sha1/],
        ['an upper-case sha1', [{ ...image, sha1: 'B'.repeat(40) }], /sha1 in lower-case/],
        ['a short sha1', [{ ...image, sha1: 'b'.repeat(39) }], /sha1 in lower-case/],
        ['another kind', [{ ...program, kind: 'emulator' }], /Invalid enum/],
    ])('SETTINGS-48: refuses %s at contract 5', (_, builds, problem) => {
        expect(issues(manifest({ sdkApi: 5 }, { builds })).join()).toMatch(problem);
    });

    it('MONO-01: a program may pin the game code beside it, for a core that checks it', () => {
        const pinned = { ...program, gameCodeSha1: [sha1, 'c'.repeat(40)] };
        const top = { sdkApi: 5, minSdk: GAME_CODE_SDK };
        expect(
            PluginManifestSchema.parse(manifest(top, { builds: [pinned] })).games[0]?.builds?.map(
                buildPin,
            ),
        ).toEqual([{ kind: 'program', gameCodeSha1: pinned.gameCodeSha1 }]);
        expect(compareVersions(GAME_CODE_SDK, SDK_VERSION)).toBeLessThanOrEqual(0);
        for (const minSdk of [undefined, '0.28.0'])
            expect(issues(manifest({ ...top, minSdk }, { builds: [pinned] })).join()).toContain(
                `needs minSdk ${GAME_CODE_SDK}`,
            );
        const refused = (build: object) =>
            issues(manifest(top, { builds: [{ ...pinned, ...build }] }));
        expect(refused({ kind: 'image', sha1 }).join()).toMatch(/only a program build/);
        expect(refused({ gameCodeSha1: [] })).toHaveLength(1);
        expect(refused({ gameCodeSha1: ['nope'] })).toHaveLength(1);
    });

    describe('an image build listing several sha1s', () => {
        const other = 'c'.repeat(40);
        const many = { id: 'CZLE.2', name: 'ZELDA', kind: 'image', sha1s: [sha1, other] };
        const top = { sdkApi: 5, minSdk: SHA1S_SDK };

        it('SETTINGS-827: takes `sha1s` for an image, and a build with `sha1` is pinned as before', () => {
            const pins = (builds: object[]) =>
                PluginManifestSchema.parse(manifest(top, { builds })).games[0]?.builds?.map(
                    buildPin,
                );
            expect(pins([{ ...many, id: 'CZLE.3' }, image])).toEqual([
                { kind: 'image', sha1s: [sha1, other] },
                { kind: 'image', sha1s: [sha1] },
            ]);
        });

        it.each([
            ['both sha1 and sha1s', { ...many, sha1 }, /exactly one of sha1 and sha1s/],
            ['neither', { ...many, sha1s: undefined }, /pinned by its sha1/],
            ['none listed', { ...many, sha1s: [] }, /at least 1/],
            [
                '21 listed',
                { ...many, sha1s: Array.from({ length: 21 }, (_, i) => `${i}`.padStart(40, 'a')) },
                /at most 20/,
            ],
            ['a duplicate', { ...many, sha1s: [sha1, sha1] }, /listed twice/],
            ['a non-hex entry', { ...many, sha1s: [sha1, 'g'.repeat(40)] }, /sha1 in lower-case/],
            ['an upper-case entry', { ...many, sha1s: ['B'.repeat(40)] }, /sha1 in lower-case/],
            [
                'a program with sha1s',
                { id: 'abc', name: 'a.elf', kind: 'program', sha1s: [sha1] },
                /only an image build has a sha1/,
            ],
        ])('SETTINGS-827: refuses an image build with %s', (_, build, problem) => {
            expect(issues(manifest(top, { builds: [build] })).join()).toMatch(problem);
        });

        it('SETTINGS-827: needs the minSdk that reads `sha1s`, which an older core refuses outright', () => {
            for (const minSdk of [undefined, '0.53.0'])
                expect(
                    issues(manifest({ sdkApi: 5, minSdk }, { builds: [many] })).join(),
                ).toContain(`needs minSdk ${SHA1S_SDK}`);
            expect(issues(manifest({ sdkApi: 5, minSdk: undefined }, { builds: [image] }))).toEqual(
                [],
            );
        });
    });

    it.each([3, 4])(
        'SETTINGS-832: tells a build that says no kind, at contract %i, the contract this core speaks',
        sdkApi => {
            const old = { id: 'CZLE.2', name: 'ZELDA' };
            expect(issues(manifest({ sdkApi }, { builds: [old] }))).toEqual([
                `built for plugin contract ${sdkApi}, this core speaks ${SDK_API}`,
            ]);
        },
    );

    it('SETTINGS-832: refuses a build that says no kind at this core’s contract, naming it', () => {
        const old = { id: 'CZLE.2', name: 'ZELDA' };
        expect(issues(manifest({ sdkApi: SDK_API }, { builds: [old] }))).toEqual([
            `a build CZLE.2 doesn't say its kind ("program" or "image")`,
        ]);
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

/* REPORTS-30: the stopped line shows the plugin's name and the game's title */
describe('REPORTS-30: the names the stopped line shows', () => {
    it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
        ['a plugin name past 80 characters', { name: 'n'.repeat(81) }, {}],
        ['a plugin name with a bidi override', { name: 'a‮b' }, {}],
        ['a game title past 80 characters', {}, { title: 't'.repeat(81) }],
        ['a game title with a bidi isolate', {}, { title: 'a⁦b' }],
        ['a game title with a control character', {}, { title: 'a\u0007b' }],
        ['a game title with a line break', {}, { title: 'a\nb' }],
        ['an empty game title', {}, { title: '' }],
    ])('refuses %s', (_what, over, game) => {
        expect(issues(manifest(over, game))).not.toEqual([]);
    });

    it('takes an 80-character title', () => {
        expect(issues(manifest({}, { title: 't'.repeat(80) }))).toEqual([]);
    });
});
