import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROGRESS_COUNTS_REFUSED, UNREACHABLE_LISTS_REFUSED } from '../counter-opens.js';
import { MABEL_IMPORT_SDK, SDK_API, SHA1S_SDK } from '../plugin-package/manifest.js';
import { SDK_VERSION } from '../plugin-package/min-sdk.js';
import { importingModule } from './testing/wasm-modules.js';
import {
    missingMapProblems,
    newNameSdkProblems,
    singleSystemProgramWarnings,
    unreadBuildProblems,
    validatePlugin,
} from './validate.js';

/* A built plugin with one game whose pack declares `declared` and whose registry map has a pin in
 * "keys", one in "secrets" and one with none; its manifest lists `builds`, its one source reads
 * `read` (no source when both are absent). */
function builtPlugin(
    declared: string[],
    builds?: { listed: string[]; read: string[] },
    catalogueOver: Record<string, unknown> = {},
    packOver: Record<string, unknown> = {},
): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-validate-'));
    const catalogue = Object.fromEntries(
        ['items', 'counters', 'flagSets', 'inventoryLayouts', 'missions', 'collectibles']
            .concat(['reference', 'chips', 'pinRules'])
            .map(k => [k, []]),
    );
    const pinCategories = declared.map(id => ({ id, label: id, shownByDefault: true }));
    const pack = { id: 'g', title: 'G', world: { unitsPerMeter: 1 }, catalogue };
    const source = (read: string[]) => ({
        gameId: 'g',
        stateSchemaVersion: 2,
        capabilities: [],
        supportedBuildIds: read.map(id => [id, { region: 'x' }]),
        executableHints: ['g'],
    });
    const description = {
        id: 'demo',
        packs: [
            { ...pack, ...packOver, catalogue: { ...catalogue, pinCategories, ...catalogueOver } },
        ],
        sources: builds ? [source(builds.read)] : [],
    };
    const code = `globalThis.__gs = { describe: () => ${JSON.stringify(JSON.stringify(description))} };\n`;
    fs.writeFileSync(path.join(dir, 'live.js'), code);
    const manifest = {
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        sdkApi: SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: createHash('sha256').update(code).digest('hex') },
        games: [
            {
                id: 'g',
                title: 'G',
                ...(builds && {
                    builds: builds.listed.map(id => ({ id, name: 'g.exe', kind: 'program' })),
                }),
            },
        ],
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    const game = path.join(dir, 'registry', 'games', 'g');
    fs.mkdirSync(path.join(game, 'maps'), { recursive: true });
    fs.writeFileSync(path.join(game, 'maps', 'a.svg'), '<svg><rect/></svg>');
    const pin = (id: string, category?: string) => ({ id, label: id, world: [0, 0, 0], category });
    const layer = {
        id: 'floor',
        name: 'Floor',
        priority: 0,
        rooms: [],
        svg: 'games/g/maps/a.svg',
        affine: [1, 0, 0, 0, 1, 0],
        headingOffsetDeg: 0,
        headingSign: 1,
        landmarks: [pin('a', 'keys'), pin('b', 'secrets'), pin('c')],
    };
    const registry = {
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 2,
        title: 'G',
        capabilities: [],
        locations: { room: { name: 'Room', map: { viewBox: [1, 1], layers: [layer] } } },
        items: {},
    };
    fs.writeFileSync(path.join(game, 'manifest.json'), JSON.stringify(registry));
    return dir;
}

describe('validatePlugin', () => {
    it('ITEMS-26: warns on a count shown twice, and still passes', async () => {
        const v = await validatePlugin(
            builtPlugin(['keys', 'secrets'], undefined, {
                counters: [{ id: 'hp', label: 'HP', role: 'health' }],
                inventoryLayouts: [
                    { kind: 'counters', id: 'link', title: 'Link', counters: ['hp'] },
                ],
            }),
            { log: () => {} },
        );
        expect(v.problems).toEqual([]);
        expect(v.report).toContainEqual(
            '  warning: g: counter "hp" is in the vitals bar and in layout link (shown twice)',
        );
    });

    it('ITEMS-42: warns on a count toward a whole that opens nothing, and still passes', async () => {
        const v = await validatePlugin(
            builtPlugin(['keys', 'secrets'], undefined, {
                counters: [{ id: 'rooms', label: 'Rooms', max: 40 }],
                counterRow: [{ kind: 'count', counter: 'rooms' }],
            }),
            { log: () => {} },
        );
        expect(v.problems).toEqual([]);
        expect(v.report).toContainEqual(
            expect.stringMatching(
                /^ {2}warning: g: counter "rooms" .* opens nothing.*\(design rule 12\)$/,
            ),
        );
    });

    it('ITEMS-80: refuses a count that opens nothing once the refusal is on, naming it', async () => {
        const v = await validatePlugin(
            builtPlugin(['keys', 'secrets'], undefined, {
                counters: [{ id: 'rooms', label: 'Rooms', max: 40 }],
                counterRow: [{ kind: 'count', counter: 'rooms' }],
            }),
            { log: () => {}, refuseProgressCounts: true },
        );
        expect(v.problems).toEqual([expect.stringMatching(/^design rule 12: g: counter "rooms" /)]);
        expect(v.report.filter(l => l.includes('opens nothing'))).toEqual([]);
    });

    const listPack = () =>
        builtPlugin(['keys', 'secrets'], undefined, {
            counters: [{ id: 'n', label: 'N' }],
            inventoryLayouts: [{ kind: 'counters', id: 'p', title: 'P', counters: ['n'] }],
            collectibles: [
                { id: 'shards', title: 'Shards', noun: 'shard', entries: [{ id: 'a', name: 'A' }] },
                {
                    id: 'rooms',
                    title: 'Rooms',
                    noun: 'room',
                    counter: 'n',
                    entries: [{ id: 'a', name: 'A' }],
                },
            ],
        });

    it('ITEMS-103: warns, by name, of a list nobody can open, and says how many it looked at', async () => {
        const v = await validatePlugin(listPack(), { log: () => {} });
        expect(v.problems).toEqual([]);
        expect(v.report).toContainEqual(
            expect.stringMatching(/^ {2}warning: g: list "shards" .*\(ITEMS-103\)$/),
        );
        expect(v.report).toContainEqual('  lists:   g: 2 lists, 1 can be opened');
    });

    it('ITEMS-103: refuses it once the refusal is on, and says no lists for a game with none', async () => {
        const refused = await validatePlugin(listPack(), {
            log: () => {},
            refuseUnreachableLists: true,
        });
        expect(refused.problems).toEqual([expect.stringMatching(/^lists: g: list "shards" /)]);
        const none = await validatePlugin(builtPlugin(['keys', 'secrets']), { log: () => {} });
        expect(none.report).toContainEqual('  lists:   g: no lists');
    });

    it('ITEMS-103: the refusal is off until the pinned plugins pass', () => {
        expect(UNREACHABLE_LISTS_REFUSED).toBe(false);
    });

    it('ITEMS-80: the refusal is off until the pinned plugins pass', () => {
        expect(PROGRESS_COUNTS_REFUSED).toBe(false);
    });

    it('passes a plugin whose registry pins name only declared categories', async () => {
        const v = await validatePlugin(builtPlugin(['keys', 'secrets']), { log: () => {} });
        expect(v.problems).toEqual([]);
        expect(v.report[0]).toBe(`demo 1.0.0 (contract ${SDK_API}): OK`);
    });

    /* Review fix: the pin problems hid the summary and the loader's warnings, labelled "refused". */
    it('reports an undeclared category as a problem, after the summary and warnings', async () => {
        const v = await validatePlugin(builtPlugin(['keys']), {
            coreVersion: '1.0.0',
            log: () => {},
        });
        expect(v.problems).toEqual([
            expect.stringMatching(/^pin category: g: 1 pin in category "secrets"/),
        ]);
        expect(v.report[0]).toMatch(/: loads, with the problems below$/);
        expect(v.report).toContainEqual('  registry: g');
        expect(v.report).toContainEqual(
            expect.stringMatching(/^ {2}warning: .*wasn't tested with core 1\.0\.0/),
        );
    });

    it('CHAT-34, CHAT-35: reports a hint when reading what the pack lacks, and the minSdk it needs', async () => {
        const dir = builtPlugin(['keys', 'secrets']);
        const hint = {
            id: 'late',
            locationIds: [],
            requires: { when: { counter: 'chapter', gte: 3 } },
            excludes: {},
            reveals: [],
            isPlotSpoiler: false,
            tiers: { '1': 'a', '2': 'b' },
        };
        fs.writeFileSync(
            path.join(dir, 'registry', 'games', 'g', 'hints.json'),
            JSON.stringify({ schemaVersion: 1, gameId: 'g', hints: [hint] }),
        );
        const v = await validatePlugin(dir, { log: () => {} });
        expect(v.problems).toEqual([
            expect.stringMatching(/^hint: g: its hints use `when`.*"minSdk": "0\.\d+\.0"/),
            'hint: g hint "late" when: unknown counter "chapter"',
        ]);
    });

    /* the core refuses code reading a build the manifest lacks; this is the other way */
    it('reports a listed build no source reads', async () => {
        const v = await validatePlugin(
            builtPlugin(['keys', 'secrets'], { listed: ['b1', 'b2'], read: ['b1'] }),
            { log: () => {} },
        );
        expect(v.problems).toEqual(['build: g lists build b2 (g.exe), which no source reads']);
        const exact = builtPlugin(['keys', 'secrets'], { listed: ['b1'], read: ['b1'] });
        expect((await validatePlugin(exact, { log: () => {} })).problems).toEqual([]);
    });

    /* M3 (security audit 2026-12-12): a plugin's own check refuses what the core would */
    it('SETTINGS-47: refuses, when it is built, code reading a game that lists no builds', async () => {
        const dir = builtPlugin([], { listed: ['b1'], read: ['b1'] });
        const file = path.join(dir, 'manifest.json');
        const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
        delete manifest.games[0].builds;
        fs.writeFileSync(file, JSON.stringify(manifest));
        expect((await validatePlugin(dir, { log: () => {} })).problems).toEqual([
            "refused: its code reads games whose builds its manifest doesn't list (g): a game it reads must list them",
        ]);
    });

    /* Why: #997 item 1, a plugin with no registry manifest passed and the app showed no map */
    it('PLUGINS-60: refuses a game that has a map but no registry manifest, naming the file', async () => {
        const dir = builtPlugin(['keys', 'secrets']);
        fs.rmSync(path.join(dir, 'registry'), { recursive: true });
        const v = await validatePlugin(dir, { log: () => {} });
        expect(v.problems).toEqual([
            'map: g has a map but registry/games/g/manifest.json is missing: add it, or say `panels: { map: false }`',
        ]);
        expect(v.report[0]).toMatch(/: loads, with the problems below$/);
    });

    it('PLUGINS-60: passes a game with no map panel and no registry manifest', async () => {
        const dir = builtPlugin([], undefined, {}, { panels: { map: false } });
        fs.rmSync(path.join(dir, 'registry'), { recursive: true });
        expect((await validatePlugin(dir, { log: () => {} })).problems).toEqual([]);
    });

    it('PLUGINS-60: passes a game whose registry manifest is there', async () => {
        const dir = builtPlugin(['keys', 'secrets']);
        expect((await validatePlugin(dir, { log: () => {} })).problems).toEqual([]);
    });

    it('labels a plugin the core refuses as refused', async () => {
        const dir = builtPlugin([]);
        fs.appendFileSync(path.join(dir, 'live.js'), '// changed\n');
        expect(await validatePlugin(dir, { log: () => {} })).toEqual({
            report: [],
            problems: ["refused: live.js doesn't match its hash"],
        });
    });
});

describe('singleSystemProgramWarnings', () => {
    const source = (gameId: string, executableHints: string[]) => ({ gameId, executableHints });

    it.each([
        [['Made.x86_64'], 'Windows'],
        [['Made', 'Made.x86_64'], 'Windows'],
        [['Made.exe'], 'Linux'],
        [['Made.EXE', 'Other.exe'], 'Linux'],
    ])('PLUGINS-68: %j names one system only, so it warns of the %s file', (hints, lacks) => {
        const warnings = singleSystemProgramWarnings([source('made-up', hints)]);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain('made-up');
        expect(warnings[0]).toContain(lacks);
    });

    it('PLUGINS-68: no warning for both systems, or for a game with no program names', () => {
        expect(
            singleSystemProgramWarnings([
                source('both', ['Made.x86_64', 'Made.exe']),
                source('emulated', []),
            ]),
        ).toEqual([]);
    });

    it('PLUGINS-68: is a warning line of the report, not a problem', async () => {
        const v = await validatePlugin(builtPlugin([], { listed: ['b'], read: ['b'] }), {
            log: () => {},
        });
        expect(v.problems.filter(p => /Linux|Windows/.test(p))).toEqual([]);
        expect(v.report.filter(l => l.startsWith('  warning: ')).join('\n')).toMatch(
            /only Linux program/,
        );
    });
});

describe('missingMapProblems', () => {
    it('PLUGINS-60: a game whose asset code builds its maps needs no registry manifest', () => {
        const packs = [{ id: 'g' }, { id: 'h' }];
        expect(missingMapProblems(packs, [], ['g'])).toEqual([
            'h has a map but registry/games/h/manifest.json is missing: add it, or say `panels: { map: false }`',
        ]);
        expect(missingMapProblems(packs, ['h'], ['g'])).toEqual([]);
    });
});

describe('unreadBuildProblems', () => {
    const source = (gameId: string, ids: string[]) => ({
        gameId,
        supportedBuildIds: new Map(ids.map(id => [id, { region: 'x' }])),
    });

    it.each([
        ['every listed build read', ['a'], [source('g', ['a'])], []],
        [
            'a build read by a second source',
            ['a', 'b'],
            [source('g', ['a']), source('g', ['b'])],
            [],
        ],
        [
            "a build only another game's source reads",
            ['a'],
            [source('h', ['a'])],
            ['g lists build a (g.exe), which no source reads'],
        ],
        ['no builds listed (an older manifest)', undefined, [], []],
    ] as const)('%s', (_, listed, sources, problems) => {
        const games = [
            {
                id: 'g',
                title: 'G',
                ...(listed && { builds: listed.map(id => ({ id, name: 'g.exe' })) }),
            },
        ];
        expect(
            unreadBuildProblems(
                { games: games.map(g => ({ ...g, inputs: [], downloads: [] })) },
                sources,
            ),
        ).toEqual(problems);
    });
});

describe('BRAND-09: a module importing from the new name needs the sdk that takes it', () => {
    const module = (host: string) => ({
        file: 'a.wasm',
        bytes: importingModule(host, 'input_read'),
    });

    it('is a problem with no minSdk or an earlier one, and none from that version on', () => {
        const problems = (minSdk?: string) => newNameSdkProblems({ minSdk }, [module('mabel')]);
        expect(problems()).toEqual([expect.stringContaining('(it says none)')]);
        expect(problems('0.53.9')).toEqual([expect.stringContaining('(it says 0.53.9)')]);
        for (const enough of [MABEL_IMPORT_SDK, '0.100.0', '1.0.0'])
            expect(problems(enough)).toEqual([]);
    });

    it('says each module, and nothing of one importing from the old name', () => {
        const modules = [module('gameslate'), { ...module('mabel'), file: 'b.wasm' }];
        expect(newNameSdkProblems({}, modules)).toEqual([expect.stringMatching(/^b\.wasm /)]);
        expect(newNameSdkProblems({}, [])).toEqual([]);
    });

    /* the version is written before it is published: until then the change note is there, and the
     * next minor is the guess; at publish the README says which version it became */
    it('names the version this ships in, and the build skill names the same', () => {
        const sdk = path.resolve(import.meta.dirname, '../..');
        const shipsIn = () => {
            const [major, minor] = SDK_VERSION.split('.').map(Number);
            if (fs.existsSync(path.join(sdk, 'changes/1042.md')))
                return `${major}.${(minor ?? 0) + 1}.0`;
            const readme = fs.readFileSync(path.join(sdk, 'README.md'), 'utf8');
            return /^- \*\*([\d.]+)\*\* \([^)]*BRAND-09/m.exec(readme)?.[1];
        };
        expect(MABEL_IMPORT_SDK).toBe(shipsIn());
        const skill = fs
            .globSync('template/claude/skills/build-*-plugin/assets.md', { cwd: sdk })
            .map(file => fs.readFileSync(path.join(sdk, file), 'utf8'));
        expect(skill).toEqual([expect.stringContaining(`"minSdk": "${MABEL_IMPORT_SDK}"`)]);
    });

    it('SHA1S_SDK names the version the several-sha1s change ships in', () => {
        const sdk = path.resolve(import.meta.dirname, '../..');
        const [major, minor] = SDK_VERSION.split('.').map(Number);
        const readme = fs.readFileSync(path.join(sdk, 'README.md'), 'utf8');
        const shipsIn = fs.existsSync(path.join(sdk, 'changes/image-sha1s.md'))
            ? `${major}.${(minor ?? 0) + 1}.0`
            : /^- \*\*([\d.]+)\*\* \([^)]*SETTINGS-827/m.exec(readme)?.[1];
        expect(SHA1S_SDK).toBe(shipsIn);
    });
});
