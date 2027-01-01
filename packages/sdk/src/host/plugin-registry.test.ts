import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HINT_WHEN_SDK, type PluginManifest } from '../plugin-package/manifest.js';
import { SDK_VERSION } from '../plugin-package/min-sdk.js';
import type { Catalogue } from '../catalogue/catalogue.js';
import {
    inspectPluginRegistry,
    readRegistryManifest,
    registryHintWhenProblems,
    registryPinCategoryProblems,
    registryPinCellProblems,
    svgProblem,
} from './plugin-registry.js';

const MANIFEST = {
    id: 'p',
    games: [{ id: 'g' }, { id: 'h' }],
} as unknown as PluginManifest;

const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g><polygon points="0,0 1,1 0,1"/><text>A &amp; B</text></g></svg>';

const landmark = (id: string, category?: string, cell?: string) => ({
    id,
    label: id,
    world: [0, 0, 0],
    ...(category === undefined ? {} : { category }),
    ...(cell === undefined ? {} : { cell }),
});
function gameManifest(
    gameId: string,
    svg = `games/${gameId}/maps/a.svg`,
    landmarks = [landmark('a'), landmark('b'), landmark('c')],
) {
    return {
        schemaVersion: 1,
        gameId,
        requiresStateSchema: 2,
        title: 'G',
        capabilities: ['location'],
        locations: {
            room: {
                name: 'Room',
                objectives: [{ id: 'exit', label: 'Exit' }],
                map: {
                    viewBox: [10, 10],
                    layers: [
                        {
                            id: 'l',
                            name: 'L',
                            priority: 0,
                            rooms: [],
                            svg,
                            affine: [1, 0, 0, 0, 1, 0],
                            headingOffsetDeg: 0,
                            headingSign: 1,
                            landmarks,
                        },
                    ],
                },
            },
        },
        items: {},
    };
}

/** A plugin folder with these files under registry/ (string: text, object: JSON, null: none). */
function pluginDir(files: Record<string, string | object | null>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-reg-'));
    for (const [rel, body] of Object.entries(files)) {
        if (body === null) continue;
        const file = path.join(dir, 'registry', rel);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
    }
    return dir;
}

const hint = (id: string, requires: object, excludes: object) => ({
    id,
    locationIds: ['room'],
    requires,
    excludes,
    reveals: [],
    isPlotSpoiler: false,
    tiers: { '1': 'a', '2': 'b' },
});

const GOOD = {
    'games/g/manifest.json': gameManifest('g'),
    'games/g/hints.json': {
        schemaVersion: 1,
        gameId: 'g',
        hints: [
            hint('declared', { objectivesIncomplete: ['exit'] }, { objectivesComplete: ['exit'] }),
        ],
    },
    'games/g/maps/a.svg': SVG,
};

describe('inspectPluginRegistry', () => {
    it('is empty for a plugin with no registry folder', () => {
        expect(
            inspectPluginRegistry(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-reg-')), MANIFEST),
        ).toEqual({ games: [], manifests: {} });
    });

    it('lists the games whose data passes every check', () => {
        expect(
            inspectPluginRegistry(
                pluginDir({
                    ...GOOD,
                    'games/h/manifest.json': gameManifest('h'),
                    'games/h/maps/a.svg': SVG,
                }),
                MANIFEST,
            ),
        ).toEqual({
            games: ['g', 'h'],
            manifests: {
                g: expect.objectContaining({ gameId: 'g' }),
                h: expect.objectContaining({ gameId: 'h' }),
            },
        });
    });

    it.each([
        [
            'a game the manifest does not list',
            { 'games/x/manifest.json': gameManifest('x') },
            /carries x/,
        ],
        ['a stray top-level file', { 'index.json': {} }, /unexpected index\.json/],
        ['a stray file in a game', { 'games/g/notes.txt': 'x' }, /unexpected notes\.txt/],
        ['a non-SVG in maps/', { 'games/g/maps/a.png': 'x' }, /unexpected maps\/a\.png/],
        ['a missing manifest', { 'games/g/manifest.json': null }, /manifest\.json: unreadable/],
        [
            'a manifest failing its schema',
            { 'games/g/manifest.json': { gameId: 'g' } },
            /manifest\.json: schemaVersion/,
        ],
        [
            'a manifest for another game',
            { 'games/g/manifest.json': gameManifest('h') },
            /says it is h/,
        ],
        [
            'hints failing their schema',
            { 'games/g/hints.json': { gameId: 'g' } },
            /hints\.json: schemaVersion/,
        ],
        [
            'hints for another game',
            { 'games/g/hints.json': { schemaVersion: 1, gameId: 'h', hints: [] } },
            /hints\.json says it is h/,
        ],
        [
            'hints gated on an objective the manifest does not declare',
            {
                'games/g/hints.json': {
                    schemaVersion: 1,
                    gameId: 'g',
                    hints: [
                        hint('a', { objectivesComplete: ['exit'] }, {}),
                        hint('b', { objectivesIncomplete: ['exitt'] }, {}),
                        hint('c', {}, { objectivesComplete: ['door'] }),
                    ],
                },
            },
            /hints\.json gates on objectives manifest\.json doesn't declare: exitt, door/,
        ],
        [
            'a layer naming a missing SVG',
            { 'games/g/manifest.json': gameManifest('g', 'games/g/maps/b.svg') },
            /names games\/g\/maps\/b\.svg/,
        ],
        [
            "a layer naming another game's SVG",
            { 'games/g/manifest.json': gameManifest('g', 'games/h/maps/a.svg') },
            /isn't in its maps/,
        ],
        [
            'an unsafe SVG',
            { 'games/g/maps/a.svg': '<svg><script>x</script></svg>' },
            /maps\/a\.svg has a <script> tag/,
        ],
    ])('refuses %s', (_, change, problem) => {
        expect(inspectPluginRegistry(pluginDir({ ...GOOD, ...change }), MANIFEST)).toMatch(problem);
    });
});

describe("MAP-644: a shared floor names a file of the game's own maps folder", () => {
    const sharedFloor = (svg: string) => {
        const base = gameManifest('g');
        const layer = base.locations.room.map.layers[0];
        return {
            ...base,
            sharedLayers: [{ ...layer, id: 'world', svg }],
        };
    };
    const run = (svg: string) =>
        inspectPluginRegistry(
            pluginDir({ ...GOOD, 'games/g/manifest.json': sharedFloor(svg) }),
            MANIFEST,
        );

    it('accepts one that is in its maps/', () => {
        expect(run('games/g/maps/a.svg')).toMatchObject({ games: ['g'] });
    });

    it.each([
        ['a file it does not have', 'games/g/maps/b.svg'],
        ["another game's file", 'games/h/maps/a.svg'],
        ['https:', 'https://host/x.svg'],
        ['http:', 'http://host/x.svg'],
        ['data:', 'data:image/svg+xml,<svg/>'],
        ['javascript:', 'javascript:alert(1)'],
        ['file:', 'file:///etc/hosts'],
        ['two slashes', '//host/x.svg'],
        ['a slash and a backslash', '/\\host/x.svg'],
        ['two backslashes', '\\\\host\\x.svg'],
        ['a leading slash', '/games/g/maps/a.svg'],
        ['dot segments', 'games/g/maps/../maps/a.svg'],
        ['dot segments, encoded', 'games/g/maps/%2e%2e/maps/a.svg'],
        ['a backslash, encoded', 'games/g%5cmaps/a.svg'],
    ])("refuses %s, in the words of a place's floor", (_what, svg) => {
        expect(run(svg)).toMatch(
            /^registry\/games\/g: shared layer world names .*, which isn't in its maps\//,
        );
    });
});

describe('registryPinCategoryProblems', () => {
    const pack = (id: string, pinCategories?: Catalogue['pinCategories']) => ({
        id,
        catalogue: { pinCategories } as Catalogue,
    });
    const KEYS = [{ id: 'keys', label: 'Keys', shownByDefault: true }];
    const dir = pluginDir({
        ...GOOD,
        'games/g/manifest.json': gameManifest('g', undefined, [
            landmark('a', 'keys'),
            landmark('b', 'secrets'),
            landmark('c'),
        ]),
    });

    it('passes pins whose categories the pack declares, or that have none', () => {
        const declared = [{ id: 'secrets', label: 'Secrets', shownByDefault: false }, ...KEYS];
        expect(registryPinCategoryProblems(dir, ['g'], [pack('g', declared)])).toEqual([]);
    });

    it.each([
        ['an undeclared category', [pack('g', KEYS)], ['secrets'], /pinCategories doesn't/],
        ['a pack with no pinCategories', [pack('g')], ['keys', 'secrets'], /pinCategories doesn't/],
        ['a game with no pack', [pack('h', KEYS)], ['keys', 'secrets'], /no loaded pack/],
    ])(
        'names each category for %s, which the loader still accepts',
        (_, packs, categories, why) => {
            expect(inspectPluginRegistry(dir, MANIFEST)).toMatchObject({ games: ['g'] });
            const problems = registryPinCategoryProblems(dir, ['g'], packs);
            expect(problems).toHaveLength(categories.length);
            categories.forEach((c, i) => {
                expect(problems[i]).toMatch(`g: 1 pin in category "${c}"`);
                expect(problems[i]).toMatch(why);
            });
        },
    );
});

describe('CHAT-34, CHAT-35: registryHintWhenProblems', () => {
    const whenHint = (id: string, when: object) => ({
        ...hint(id, { when }, {}),
        locationIds: [],
    });
    const dirWith = (...hints: object[]) =>
        pluginDir({
            ...GOOD,
            'games/g/hints.json': { schemaVersion: 1, gameId: 'g', hints },
        });
    const pack = (id: string) => ({
        id,
        catalogue: {
            items: [{ id: 'lamp' }],
            counters: [{ id: 'chapter' }],
            missions: [{ id: 'm1' }],
            flagSets: ['story'],
        } as unknown as Catalogue,
    });
    const SDK = HINT_WHEN_SDK;

    it('CHAT-34: passes a when reading what the pack declares, and flags (which a pack does not declare)', () => {
        const dir = dirWith(
            whenHint('a', { all: [{ counter: 'chapter', gte: 3 }, { has: 'lamp' }] }),
            whenHint('b', { flag: 'anything' }),
        );
        expect(registryHintWhenProblems(dir, ['g'], [pack('g')], SDK)).toEqual([]);
    });

    it('CHAT-34: names each id the pack lacks, with the hint', () => {
        const dir = dirWith(
            whenHint('late', { all: [{ counter: 'chaptr', gte: 3 }, { has: 'lampp' }] }),
            whenHint('bits', { bit: { set: 'nope', index: 1, mask: 1 } }),
        );
        expect(registryHintWhenProblems(dir, ['g'], [pack('g')], SDK)).toEqual([
            'g hint "late" when: unknown item "lampp"',
            'g hint "late" when: unknown counter "chaptr"',
            'g hint "bits" when: undeclared flag set "nope"',
        ]);
    });

    it('CHAT-34: a game with a when and no pack cannot be checked, and says so', () => {
        const dir = dirWith(whenHint('a', { flag: 'f' }));
        expect(registryHintWhenProblems(dir, ['g'], [pack('h')], SDK)).toEqual([
            expect.stringMatching(/^g: .*no loaded pack/),
        ]);
    });

    it('CHAT-35: a plugin using when needs minSdk, once per game', () => {
        const dir = dirWith(whenHint('a', { flag: 'f' }), whenHint('b', { flag: 'g' }));
        for (const minSdk of [undefined, '0.1.0']) {
            expect(registryHintWhenProblems(dir, ['g'], [pack('g')], minSdk)).toEqual([
                expect.stringContaining(`set "minSdk": "${HINT_WHEN_SDK}" or later`),
            ]);
        }
        expect(registryHintWhenProblems(dir, ['g'], [pack('g')], '99.0.0')).toEqual([]);
    });

    it('CHAT-35: a game whose hints have no when asks nothing', () => {
        expect(registryHintWhenProblems(pluginDir(GOOD), ['g'], [], undefined)).toEqual([]);
        expect(
            registryHintWhenProblems(
                pluginDir({ ...GOOD, 'games/g/hints.json': null }),
                ['g'],
                [],
                undefined,
            ),
        ).toEqual([]);
    });

    it('CHAT-35: HINT_WHEN_SDK is the version the change ships in', () => {
        const sdk = path.resolve(import.meta.dirname, '../..');
        const [major, minor] = SDK_VERSION.split('.').map(Number);
        const readme = fs.readFileSync(path.join(sdk, 'README.md'), 'utf8');
        const shipsIn = fs.existsSync(path.join(sdk, 'changes/1310-hint-when.md'))
            ? `${major}.${(minor ?? 0) + 1}.0`
            : /^- \*\*([\d.]+)\*\* \([^)]*CHAT-35/m.exec(readme)?.[1];
        expect(HINT_WHEN_SDK).toBe(shipsIn);
    });
});

describe('readRegistryManifest', () => {
    it('reads a game manifest the registry check passed', () => {
        const dir = pluginDir(GOOD);
        expect(
            readRegistryManifest(dir, 'g').locations['room']?.map?.layers[0]?.landmarks,
        ).toHaveLength(3);
    });

    it('throws, naming the file, when it no longer parses', () => {
        const dir = pluginDir({ 'games/g/manifest.json': { gameId: 'g' } });
        expect(() => readRegistryManifest(dir, 'g')).toThrow(
            /games\/g\/manifest\.json: schemaVersion/,
        );
    });
});

describe('svgProblem', () => {
    it('passes shapes and text', () => expect(svgProblem(SVG)).toBeNull());
    it.each([
        ['<svg onload="x()"></svg>', /on\[a-z\]/],
        ['<svg><a href="javascript:x"></a></svg>', /javascript/],
        ['<svg><image href="x.png"/></svg>', /href/],
        ['<svg><foreignObject/></svg>', /<foreignObject> tag/],
        ['<svg><style>x</style></svg>', /<style> tag/],
        ['<!DOCTYPE svg [<!ENTITY x "y">]><svg/>', /DOCTYPE/],
        ['<svg><text>A & B</text></svg>', /bare &/],
    ])('refuses %s', (svg, problem) => expect(svgProblem(svg)).toMatch(problem));
});

/* MAP-124 */
describe('registryPinCellProblems', () => {
    const dir = pluginDir({
        ...GOOD,
        'games/g/manifest.json': gameManifest('g', undefined, [
            landmark('a', undefined, 'hall'),
            landmark('b'),
            landmark('c'),
        ]),
    });

    it('reports a pin whose layer names no such cell, which the loader still accepts', () => {
        expect(inspectPluginRegistry(dir, MANIFEST)).toMatchObject({ games: ['g'] });
        const problems = registryPinCellProblems(dir, ['g']);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch('g: 1 pin(s)');
    });
});
