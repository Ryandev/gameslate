import { describe, expect, it } from 'vitest';
import {
    fileGrantKey,
    fileGrantPermissions,
    fileLines,
    patternWords,
    pluginFileGrants,
    unacceptedGrants,
} from './file-grants.js';
import { PluginManifestSchema } from './manifest-schema.js';

const sha = '0'.repeat(64);

const manifest = (inputs: unknown[], assets = true) =>
    PluginManifestSchema.parse({
        id: 'p',
        name: 'P',
        version: '1.0.0',
        sdkApi: 5,
        minSdk: '0.15.0',
        code: { file: 'live.js', sha256: sha },
        ...(assets ? { assets: { file: 'assets.js', sha256: sha } } : {}),
        games: [{ id: 'a', title: 'A', inputs }],
    });

describe('pluginFileGrants', () => {
    it('FILES-07: pairs every folder with every pattern, once, whether or not it is on this PC', () => {
        const m = manifest([
            {
                label: 'Port',
                folders: ['~/Games/soh', '~/Games/Soh2'],
                files: ['a.json', 'mods/*.o2r'],
            },
            { label: 'ROM', folders: ['~/Games/soh'], extensions: ['.z64'] },
            { label: 'Again', folders: ['~/Games/soh'], files: ['a.json'] },
        ]);
        expect(pluginFileGrants(m)).toEqual([
            { folder: '~/Games/soh', pattern: 'a.json' },
            { folder: '~/Games/soh', pattern: 'mods/*.o2r' },
            { folder: '~/Games/Soh2', pattern: 'a.json' },
            { folder: '~/Games/Soh2', pattern: 'mods/*.o2r' },
            { folder: '~/Games/soh', pattern: '*.z64' },
        ]);
    });

    it('FILES-29: a * folder grant carries the wide mark, any other does not', () => {
        const m = manifest([
            {
                label: 'Disc',
                folders: ['~/.local/share/chimera/content/dreamcast'],
                files: ['*/*.gdi', 'disc/*.gdi', '*.cdi'],
            },
        ]);
        expect(pluginFileGrants(m)).toEqual([
            {
                folder: '~/.local/share/chimera/content/dreamcast',
                pattern: '*/*.gdi',
                folderNames: 'wide',
            },
            { folder: '~/.local/share/chimera/content/dreamcast', pattern: 'disc/*.gdi' },
            { folder: '~/.local/share/chimera/content/dreamcast', pattern: '*.cdi' },
        ]);
    });

    it('FILES-29: a yes recorded before the mark does not cover a * folder grant', () => {
        const wanted = pluginFileGrants(
            manifest([
                {
                    label: 'Disc',
                    folders: ['~/.local/share/chimera/content/dreamcast'],
                    files: ['*/*.gdi', '*.cdi'],
                },
            ]),
        );
        const oldYes = [
            { folder: '~/.local/share/chimera/content/dreamcast', pattern: '*/*.gdi' },
            { folder: '~/.local/share/chimera/content/dreamcast', pattern: '*.cdi' },
        ];
        expect(unacceptedGrants(wanted, oldYes)).toEqual([
            {
                folder: '~/.local/share/chimera/content/dreamcast',
                pattern: '*/*.gdi',
                folderNames: 'wide',
            },
        ]);
        expect(unacceptedGrants(wanted, wanted)).toEqual([]);
    });

    it('FILES-29: the permission key of an unmarked grant is as it was', () => {
        expect(
            fileGrantKey({ folder: '~/.local/share/chimera/content/dreamcast', pattern: '*.cdi' }),
        ).toBe('["~/.local/share/chimera/content/dreamcast","*.cdi"]');
    });

    it('FILES-07: a plugin without asset code reads no files', () => {
        expect(pluginFileGrants(manifest([{ label: 'R', folders: ['~/Games/x'] }], false))).toEqual(
            [],
        );
    });
});

describe('unacceptedGrants', () => {
    const a = { folder: '~/Games/soh', pattern: '*.json' };
    const b = { folder: '~/Games/soh', pattern: 'shipofharkinian.json' };
    const c = { folder: '~/Games/Other', pattern: '*.json' };

    it.each([
        ['a pattern added asks', [a, b], [a], [b]],
        ['a pattern removed never asks', [a], [a, b], []],
        ['a narrower rewrite asks: patterns are compared word for word', [b], [a], [b]],
        ['the same pattern in another folder asks', [a, c], [a], [c]],
        ['nothing new asks for nothing', [a, b], [b, a], []],
    ])('FILES-10: %s', (_name, wanted, accepted, want) => {
        expect(unacceptedGrants(wanted, accepted)).toEqual(want);
    });
});

describe('fileLines', () => {
    it.each([
        ['*', 'every file'],
        ['*.o2r', 'every .o2r file'],
        ['shipofharkinian.json', 'shipofharkinian.json'],
        ['game*', 'files named like game*'],
        ['*.*', 'files named like *.*'],
        ['a*.bin', 'files named like a*.bin'],
    ])('FILES-06: %s reads "%s"', (pattern, words) => {
        expect(patternWords(pattern)).toBe(words);
    });

    it('FILES-06: one line per folder, its subfolders after its own files', () => {
        expect(
            fileLines([
                { folder: '~/Games/soh', pattern: 'mods/*.o2r' },
                { folder: '~/Games/soh', pattern: 'shipofharkinian.json' },
                { folder: '~/Games/soh', pattern: '*.o2r' },
                { folder: '~/Games/soh', pattern: 'mods/*.otr' },
            ]),
        ).toEqual([
            {
                folder: '~/Games/soh',
                files: 'shipofharkinian.json, every .o2r file; in its mods folder: every .o2r file, every .otr file',
            },
        ]);
    });

    it('FILES-26: a * folder part reads as each folder inside the picked one', () => {
        expect(
            fileLines([
                { folder: '~/.local/share/chimera/content/dreamcast', pattern: '*/*.gdi' },
                { folder: '~/.local/share/chimera/content/dreamcast', pattern: '*/*.bin' },
            ]),
        ).toEqual([
            {
                folder: '~/.local/share/chimera/content/dreamcast',
                files: 'in each folder inside it: every .gdi file, every .bin file',
            },
        ]);
    });

    it('FILES-06: every file first, then names, then the rest', () => {
        const lines = fileLines([
            { folder: '~/ROMs/n64', pattern: '*.z64' },
            { folder: '~/Games/soh', pattern: 'shipofharkinian.json' },
            { folder: '~/Games/doom', pattern: 'base/*' },
        ]);
        expect(lines.map(l => l.folder)).toEqual(['~/Games/doom', '~/Games/soh', '~/ROMs/n64']);
        expect(lines[0]?.files).toBe('in its base folder: every file');
    });
});

describe('fileGrantPermissions', () => {
    it('FILES-10: one line a grant, keyed by it, naming the subfolder', () => {
        expect(
            fileGrantPermissions([
                { folder: '~/Games/soh', pattern: 'mods/*.o2r' },
                { folder: '~/Games/soh', pattern: '*' },
            ]),
        ).toEqual([
            {
                key: 'files:["~/Games/soh","mods/*.o2r"]',
                label: 'Read every .o2r file in ~/Games/soh/mods to build maps',
            },
            {
                key: 'files:["~/Games/soh","*"]',
                label: 'Read every file in ~/Games/soh to build maps',
            },
        ]);
    });
});

/* Ship of Harkinian's own folder (SETTINGS-142..146, #341): a plugin may offer it, the player is
 * shown it with exactly the files asked for, and an update adding it asks again. */
describe('~/.local/share/soh', () => {
    const SOH = '~/.local/share/soh';
    const named = {
        label: 'Ship',
        folders: [SOH],
        files: ['*.o2r', '*.otr', 'shipofharkinian.json', 'mods/*.o2r'],
    };

    it('SETTINGS-142: a manifest may offer it, with its mods folder', () => {
        expect(() => manifest([{ ...named, folders: [SOH, `${SOH}/mods`] }])).not.toThrow();
        expect(() => manifest([{ ...named, folders: [`${SOH}/.cache`] }])).toThrow(/hidden/);
        expect(() => manifest([{ ...named, folders: ['~/.local/share/other'] }])).toThrow(
            /not a game folder/,
        );
    });

    it('SETTINGS-144: it names the one settings file, and a type of the same location does not widen it', () => {
        expect(pluginFileGrants(manifest([named])).map(g => g.pattern)).toEqual([
            '*.o2r',
            '*.otr',
            'shipofharkinian.json',
            'mods/*.o2r',
        ]);
        expect(() => manifest([{ ...named, extensions: ['.json'] }])).toThrow(/not both/);
        expect(() =>
            manifest([{ label: 'Ship', folders: [SOH], files: ['/etc/passwd'] }]),
        ).toThrow();
    });

    it('SETTINGS-145, FILES-31: the player is shown the folder and what is asked in it', () => {
        expect(fileLines(pluginFileGrants(manifest([named])))).toEqual([
            {
                folder: SOH,
                files: 'every .o2r file, every .otr file, shipofharkinian.json; in its mods folder: every .o2r file',
            },
        ]);
    });

    it('SETTINGS-146, FILES-31: an update adding the folder asks for its grants alone', () => {
        const before = pluginFileGrants(
            manifest([{ label: 'Ship', folders: ['~/Games/ShipOfHarkinan'], files: ['*.o2r'] }]),
        );
        const after = pluginFileGrants(
            manifest([
                { label: 'Ship', folders: ['~/Games/ShipOfHarkinan', SOH], files: ['*.o2r'] },
            ]),
        );
        expect(unacceptedGrants(after, before)).toEqual([{ folder: SOH, pattern: '*.o2r' }]);
        expect(fileGrantPermissions(unacceptedGrants(after, before)).map(p => p.label)).toEqual([
            `Read every .o2r file in ${SOH} to build maps`,
        ]);
    });
});
