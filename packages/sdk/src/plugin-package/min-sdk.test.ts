import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contractProblemOfRaw, SDK_VERSION } from './min-sdk.js';
import { minSdkProblem, minSdkProblemOfRaw } from './min-sdk-schema.js';
import { PluginManifestSchema } from './manifest-schema.js';

describe('SDK_VERSION', () => {
    it("SETTINGS-68: is the sdk package's own version", () => {
        const pkg: unknown = JSON.parse(
            fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
        );
        expect(pkg).toMatchObject({ version: SDK_VERSION });
    });
});

describe('minSdkProblem', () => {
    it.each([
        [undefined, '0.4.8'],
        ['0.4.9', '0.4.9'],
        ['0.4.9', '0.5.0'],
        ['0.4.9', '1.0.0'],
    ])('SETTINGS-67: minSdk %s is met by a core with sdk %s', (minSdk, core) => {
        expect(minSdkProblem({ minSdk }, core)).toBeNull();
    });

    it.each([
        ['0.4.9', '0.4.8'],
        ['0.10.0', '0.9.9'],
        ['1.0.0', '0.99.99'],
    ])(
        'SETTINGS-66: minSdk %s is not met by a core with sdk %s, and the reason names both',
        (minSdk, core) => {
            expect(minSdkProblem({ minSdk }, core)).toBe(
                `This plugin needs a newer Mabel: update Mabel and try again (it needs sdk ${minSdk} or later; this one has ${core}).`,
            );
        },
    );
});

describe('minSdkProblemOfRaw', () => {
    it.each([
        [{ minSdk: '9.0.0', games: 'a shape this core cannot read' }, '0.4.8'],
        [{ minSdk: '0.10.0' }, '0.9.9'],
    ])('SETTINGS-147: reads minSdk from %j before any schema, and refuses it', (raw, core) => {
        expect(minSdkProblemOfRaw(raw, core)).toBe(minSdkProblem({ minSdk: raw.minSdk }, core));
        expect(minSdkProblemOfRaw(raw, core)).toContain('This plugin needs a newer Mabel');
    });

    it.each([
        [{ minSdk: '0.4.9' }, '0.4.9'],
        [{}, '0.4.9'],
        [{ minSdk: 5 }, '0.4.9'],
        [{ minSdk: '^1.0.0' }, '0.4.9'],
        [null, '0.4.9'],
        ['text', '0.4.9'],
        [[], '0.4.9'],
    ])('SETTINGS-147: says nothing for %j: the schema judges it', (raw, core) => {
        expect(minSdkProblemOfRaw(raw, core)).toBeNull();
    });
});

describe('a version too long to be a version', () => {
    const long = `1${'0'.repeat(400)}.0.0`;

    it('SETTINGS-147: is left to the schema, which refuses it: no sentence echoes it', () => {
        expect(minSdkProblemOfRaw({ minSdk: long }, '0.43.0')).toBeNull();
        expect(minSdkProblemOfRaw({ minSdk: '1234567890.0.0' }, '0.43.0')).toBeNull();
    });

    it('SETTINGS-65: a manifest carrying one is refused by the schema', () => {
        const base = {
            id: 'demo',
            name: 'Demo',
            version: '1.0.0',
            sdkApi: 5,
            code: { file: 'live.js', sha256: 'a'.repeat(64) },
            games: [{ id: 'g', title: 'G' }],
        };
        expect(PluginManifestSchema.safeParse({ ...base, minSdk: long }).success).toBe(false);
        expect(PluginManifestSchema.safeParse({ ...base, version: long }).success).toBe(false);
    });

    it('SETTINGS-147: a long but real version (a date) still compares, and its sentence stays short', () => {
        const said = minSdkProblemOfRaw({ minSdk: '999999999.0.0' }, '0.43.0');
        expect(said).toContain('needs sdk 999999999.0.0 or later');
        expect(said?.length).toBeLessThan(200);
        expect(minSdkProblemOfRaw({ minSdk: '0.43.0' }, '0.9.0')).toContain('newer Mabel');
        expect(minSdkProblemOfRaw({ minSdk: '0.9.0' }, '0.43.0')).toBeNull();
    });
});

describe('PluginManifestSchema minSdk', () => {
    const base = {
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        sdkApi: 5,
        code: { file: 'live.js', sha256: 'a'.repeat(64) },
        games: [{ id: 'g', title: 'G' }],
    };

    it.each(['0.14.0', '0.14.1', '0.15.0', '1.0.0', '0.100.0'])(
        'SETTINGS-65: takes minSdk %s, at or past the first sdk that reads it',
        minSdk => {
            expect(PluginManifestSchema.safeParse({ ...base, minSdk }).success).toBe(true);
        },
    );

    it.each(['0.4.9', '0.13.99', '0.0.0'])(
        'SETTINGS-65: refuses minSdk %s, below the first sdk that reads it',
        minSdk => {
            expect(PluginManifestSchema.safeParse({ ...base, minSdk }).success).toBe(false);
        },
    );

    it('SETTINGS-65: takes no minSdk', () => {
        expect(PluginManifestSchema.safeParse(base).success).toBe(true);
    });

    it.each(['0.4', 'v0.4.9', '^0.4.9', '', 'latest'])('SETTINGS-65: refuses minSdk %j', minSdk => {
        expect(PluginManifestSchema.safeParse({ ...base, minSdk }).success).toBe(false);
    });
});

describe('what plugin authors are told about minSdk', () => {
    const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

    it('SETTINGS-69: the build skill says when to set it, and the README marks its version', () => {
        const skill = read('../../template/claude/skills/build-mabel-plugin/SKILL.md');
        expect(skill).toMatch(/`minSdk` only when needed/);
        expect(skill).toMatch(/Never set it to the sdk you build with/);
        expect(skill).not.toMatch(/6a\./);
        expect(read('../../README.md')).toMatch(/\*\*0\.14\.0\*\*: a manifest may carry `minSdk`/);
    });
});

describe('SETTINGS-50, SETTINGS-832: contractProblemOfRaw tells a manifest of another contract its contract, before the schema', () => {
    /* shaped like a real contract-4 manifest: kindless builds, a key this schema doesn't know */
    const four = {
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        sdkApi: 4,
        author: 'A',
        retiredKey: 1,
        games: [{ id: 'g', title: 'G', builds: [{ id: 'NTST.2', name: 'G' }] }],
    };
    it('says the exact words, whatever else the manifest holds', () => {
        expect(contractProblemOfRaw(four)).toBe('built for plugin contract 4, this core speaks 5');
        expect(contractProblemOfRaw({ ...four, sdkApi: 6 })).toBe(
            'built for plugin contract 6, this core speaks 5',
        );
    });
    it("says nothing for this core's contract or a value that is no contract (the schema judges it)", () => {
        for (const raw of [{ sdkApi: 5 }, { sdkApi: '4' }, { sdkApi: 4.5 }, {}, null, 'x'])
            expect(contractProblemOfRaw(raw)).toBeNull();
    });
});
