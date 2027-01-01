import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fuzzParameters } from '../testing/fuzz-settings.js';
import { PluginManifestSchema } from './manifest-schema.js';

/*
 * Property tests of the plugin manifest, which a plugin's author and any URL a player adds
 * control. For any JSON value `safeParse` returns a typed result and never throws; for a manifest
 * it accepts, no file name, folder or download URL it carries leaves its root (`..`, a separator,
 * an absolute path, NUL) or reaches anything but https. Run counts and the seed come from the
 * environment (`testing/fuzz-settings.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

const sha256 = 'a'.repeat(64);
/* mostly valid values, so that a share of the manifests pass and the properties see them */
const hostileText = fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom('live.js', 'assets.js', 'x') },
    { weight: 3, arbitrary: fc.constantFrom('..', '.', '', '/', '\\', '\0', '~', '../x', 'a/b') },
    { weight: 2, arbitrary: fc.string({ unit: 'binary', maxLength: 12 }) },
    { weight: 1, arbitrary: fc.constant('x'.repeat(300)) },
);
const hostileWasm = fc.oneof(
    { weight: 4, arbitrary: fc.constantFrom('a.wasm', 'b.wasm') },
    { weight: 2, arbitrary: hostileText.map(t => t + '.wasm') },
);
const hostileFile = fc.oneof(
    { weight: 4, arbitrary: fc.constantFrom('*.z64', 'game.json', 'mods/*.o2r') },
    { weight: 2, arbitrary: hostileText },
);
const hostileFolder = fc.oneof(
    { weight: 4, arbitrary: fc.constantFrom('~/Games/Demo', '~/ROMs/n64') },
    { weight: 2, arbitrary: hostileText },
    {
        weight: 3,
        arbitrary: fc
            .array(hostileText, { minLength: 1, maxLength: 4 })
            .map(parts => '~/Games/' + parts.join('/')),
    },
);
const hostileUrl = fc.oneof(
    { weight: 4, arbitrary: fc.constant('https://example.com/a') },
    { weight: 1, arbitrary: hostileText },
    fc.constantFrom(
        'https://example.com/a',
        'http://example.com/a',
        'https://user:pw@example.com/a',
        'https://example.com/{x}',
        'file:///etc/passwd',
    ),
);
const jsonValue = fc.jsonValue({ maxDepth: 4 });

/* a valid manifest with one field hostile, chosen per run (hostile text where a path or an
 * address goes): the rest stays valid, so the schema's check on that one field decides */
const FIELDS = ['code', 'assets', 'wasm', 'folders', 'files', 'url', 'extra'] as const;
const nearManifest = fc
    .record({
        code: hostileText,
        assets: fc.option(hostileText, { nil: undefined }),
        wasm: fc.uniqueArray(hostileWasm, { maxLength: 3 }),
        folders: fc.array(hostileFolder, { minLength: 1, maxLength: 3 }),
        files: fc.option(fc.uniqueArray(hostileFile, { minLength: 1, maxLength: 3 }), {
            nil: undefined,
        }),
        url: hostileUrl,
        only: fc.constantFrom(...FIELDS),
        extra: fc.oneof(
            { weight: 8, arbitrary: fc.constant({}) },
            fc.dictionary(fc.constantFrom('__proto__', 'constructor', 'bundle'), jsonValue, {
                maxKeys: 2,
            }),
        ),
    })
    .map(h => {
        const mine = <K extends (typeof FIELDS)[number], V>(field: K, hostile: V, valid: V): V =>
            h.only === field ? hostile : valid;
        return {
            code: mine('code', h.code, 'live.js'),
            assets: mine('assets', h.assets, undefined),
            wasm: mine('wasm', h.wasm, ['a.wasm']),
            folders: mine('folders', h.folders, ['~/Games/Demo']),
            files: mine('files', h.files, undefined),
            url: mine('url', h.url, 'https://example.com/a'),
            extra: mine('extra', h.extra, {}),
        };
    })
    .map(f => ({
        ...f.extra,
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        sdkApi: 5,
        minSdk: '0.15.0',
        code: { file: f.code, sha256 },
        ...(f.assets === undefined ? {} : { assets: { file: f.assets, sha256 } }),
        wasm: f.wasm.map(file => ({ file, sha256 })),
        games: [
            {
                id: 'g',
                title: 'G',
                inputs: [
                    {
                        label: 'Where',
                        folders: f.folders,
                        ...(f.files === undefined ? {} : { files: f.files }),
                    },
                ],
                downloads: [{ id: 'd', url: f.url, sha256 }],
            },
        ],
    }));

const isPlainName = (name: string): boolean =>
    name !== '' && name !== '.' && name !== '..' && !/[/\\\0]/.test(name) && !name.startsWith('/');

describe('plugin manifest properties', () => {
    it(
        'any JSON value gives a typed result, never a throw',
        () => {
            fc.assert(
                fc.property(jsonValue, value => {
                    const result = PluginManifestSchema.safeParse(value);
                    expect(typeof result.success).toBe('boolean');
                    expect({}).not.toHaveProperty('id');
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'a manifest it accepts holds no path that leaves its root and no address but https',
        () => {
            let accepted = 0;
            fc.assert(
                fc.property(nearManifest, value => {
                    const result = PluginManifestSchema.safeParse(value);
                    if (!result.success) return;
                    accepted++;
                    const m = result.data;
                    const names = [
                        m.code?.file,
                        ...m.games.map(g => g.live?.file),
                        m.assets?.file,
                        ...(m.wasm ?? []).map(w => w.file),
                    ];
                    for (const name of names.filter((n): n is string => n !== undefined))
                        expect(isPlainName(name)).toBe(true);
                    for (const game of m.games)
                        for (const input of game.inputs) {
                            for (const folder of input.folders) {
                                expect(folder.startsWith('~/')).toBe(true);
                                expect(folder.split('/')).not.toContain('..');
                                expect(folder).not.toContain('\0');
                            }
                            for (const pattern of input.files ?? []) {
                                expect(pattern.startsWith('/')).toBe(false);
                                expect(pattern.split('/')).not.toContain('..');
                                expect(pattern).not.toContain('\0');
                            }
                        }
                    for (const game of m.games)
                        for (const download of game.downloads) {
                            expect(new URL(download.url).protocol).toBe('https:');
                        }
                }),
                PARAMS,
            );
            /* a property over accepted manifests that accepts none checks nothing */
            expect(accepted).toBeGreaterThan(0);
        },
        TIMEOUT_MS,
    );
});
