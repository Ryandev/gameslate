import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    GameSupportSchema,
    SUPPORT_TABLE_END,
    SUPPORT_TABLE_START,
} from '../game-support/game-support.js';
import { fileFromSupport, type SupportFile } from '../game-support/support-file.js';
import { insertGameSupportBlock } from '../game-support/support-render.js';
import {
    SAMPLE_BODY,
    SAMPLE_CONTEXT,
    SAMPLE_README,
    SAMPLE_YAML,
} from '../game-support/testing/sample-game.js';
import { NOT_IN_GAME } from '../game-support/full-list/not-in-game.js';
import { parseSupportYaml } from '../game-support/yaml.js';
import type { GamePack } from '../pack/pack.js';
import type { GameManifest } from '../registry.js';
import {
    checkPluginSupport,
    supportContextsFromPlugin,
    verifyOrWriteSupportDocs,
} from './game-support.js';
import { compareWithCode } from './compare-with-code.js';
import { markAnEnemy, sampleMaps, samplePlugin } from './testing/sample-plugin.js';
import type { InspectedPlugin } from './inspect.js';

const pack = (id: string) => ({ id, catalogue: { pinRules: [] } }) as unknown as GamePack;

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function builtDir(gameId: string, locations: GameManifest['locations']): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-support-'));
    dirs.push(dir);
    const file = path.join(dir, 'registry', 'games', gameId, 'manifest.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const manifest = {
        schemaVersion: 1,
        gameId,
        requiresStateSchema: 2,
        title: 'G',
        capabilities: ['location'],
        locations,
        items: {},
    };
    fs.writeFileSync(file, JSON.stringify(manifest));
    return dir;
}

describe('supportContextsFromPlugin', () => {
    it('gives a game its registry locations, and none to a game without registry data', () => {
        const locations = { room: { name: 'Room' } };
        const inspected = {
            live: { packs: [pack('g'), pack('h')], sources: [] },
            assets: null,
            registryGames: ['g'],
        } as unknown as Pick<InspectedPlugin, 'live' | 'assets' | 'registryGames'>;
        const contexts = supportContextsFromPlugin(inspected, builtDir('g', locations));
        expect(contexts.get('g')?.registryLocations).toEqual(locations);
        expect(contexts.get('h')).not.toHaveProperty('registryLocations');
    });
});

/* ---- support.json (#427, docs/specs/game-support.md) ---- */

interface Folder {
    games: string;
    top: string;
}

function gamesFolder(files: Record<string, string>): Folder {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-support-file-'));
    dirs.push(dir);
    for (const [name, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), text);
    }
    return { games: path.join(dir, 'plugin'), top: path.join(dir, 'README.md') };
}

const TOP = `# Games\n\n${SUPPORT_TABLE_START}\n${SUPPORT_TABLE_END}\n`;
const sampleFile = (): SupportFile =>
    fileFromSupport(GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML)));
const recordText = (file: SupportFile): string => `${JSON.stringify(file, null, 2)}\n`;
const readmeWithBlock = (file: SupportFile): string => insertGameSupportBlock(SAMPLE_BODY, file);
const verify = (folder: Folder, write = false) =>
    verifyOrWriteSupportDocs({
        gamesDir: folder.games,
        topReadmePath: folder.top,
        codeByGame: new Map([['sample-game', SAMPLE_CONTEXT]]),
        write,
    });

describe('a game read from its support.json', () => {
    const fileFolder = (file = sampleFile(), readme = readmeWithBlock(file)): Folder =>
        gamesFolder({
            'plugin/sample-game/support.json': recordText(file),
            'plugin/sample-game/README.md': readme,
            'README.md': TOP,
        });

    it("SUPPORT-51: a record's count is held to what the pack shows", () => {
        const file = sampleFile();
        /* the sample pack has no side quest, so none says what it gives */
        const count = { have: 3, of: 3 };
        const entry = { state: 'yes' as const, seen: 'a run', count };
        const claims = { ...file, features: { ...file.features, 'missions.rewards': entry } };
        const { problems } = verify(fileFolder(claims), true);
        expect(problems.join()).toContain('missions.rewards says it has 3, but the code finds 0');
    });

    const withMarks = (marks: SupportFile['features']): SupportFile => {
        const file = sampleFile();
        return { ...file, features: { ...file.features, ...marks } };
    };
    const packWithFoes = {
        ...SAMPLE_CONTEXT.pack,
        catalogue: { ...SAMPLE_CONTEXT.pack.catalogue, actorNotes: { file: 'notes/foes.json' } },
    };
    const verifyWith = (file: SupportFile, mapsDir?: string) => {
        const folder = fileFolder(file);
        return verifyOrWriteSupportDocs({
            gamesDir: folder.games,
            topReadmePath: folder.top,
            codeByGame: new Map([['sample-game', { ...SAMPLE_CONTEXT, pack: packWithFoes }]]),
            write: true,
            mapsDir,
        });
    };
    const maps = (icons: string[]) => {
        const dir = sampleMaps(icons);
        dirs.push(dir);
        return dir;
    };
    const five = { have: 5, of: 5 };
    const madeUp = withMarks({ 'look.tabIcons': { state: 'yes', seen: 'a run', count: five } });

    it('SUPPORT-51: a made-up count falls once the built maps are given', () => {
        expect(verifyWith(madeUp, maps(['logo'])).problems.join()).toContain(
            'look.tabIcons says it has 5, but the code finds 0',
        );
    });

    it('SUPPORT-51: with maps, a mark of an older record that is too high fails too', () => {
        const older = withMarks({ 'ref.enemyPictures': { state: 'yes', seen: 'a run' } });
        expect(verifyWith(older).problems).toEqual([]);
        /* the sample build's one enemy has no picture */
        expect(verifyWith(older, maps([])).problems.join()).toContain('ref.enemyPictures is "yes"');
    });

    it('SUPPORT-51: without maps it says by name which marks were not checked', () => {
        const { problems, unchecked } = verifyWith(madeUp);
        expect(problems).toEqual([]);
        const notChecked = [
            expect.stringMatching(
                /support\.json: not checked.*maps.*: look\.tabIcons, map\.routes$/,
            ),
        ];
        expect(unchecked).toEqual(notChecked);
        /* a folder without this game's build checks nothing either */
        const empty = path.join(maps([]), 'sample-game');
        expect(verifyWith(madeUp, empty).unchecked).toEqual(notChecked);
        /* the sample's "no" on routes beside its player position waits for a pin (SUPPORT-62) */
        expect(verifyWith(sampleFile()).unchecked).toEqual([
            expect.stringMatching(/maps.*: map\.routes$/),
        ]);
        const seenOnly = withMarks({
            'map.overworld': {
                state: 'yes',
                seen: 'a run',
                count: { have: 2, of: 2, from: 'the credits' },
            },
        });
        expect(verifyWith(seenOnly, maps([])).unchecked).toEqual([
            expect.stringMatching(/no code counts these.*: map\.overworld$/),
        ]);
    });

    it('SUPPORT-51: maps that cannot be read are a problem of the record', () => {
        const dir = maps([]);
        fs.writeFileSync(path.join(dir, 'sample-game', 'manifest.json'), '{}');
        expect(verifyWith(madeUp, dir).problems.join()).toContain('support.json: the count failed');
    });

    it('SUPPORT-51: a folder of maps that is not there is refused, never read as no maps', async () => {
        const plugin = samplePlugin();
        dirs.push(plugin);
        const { games, top } = fileFolder(madeUp);
        const gone = path.join(maps([]), 'mistyped');
        const { problems } = await checkPluginSupport({
            gamesDir: games,
            topReadmePath: top,
            builtDir: plugin,
            mapsDir: gone,
            log: () => undefined,
            now: () => 0,
        });
        expect(problems).toEqual([`--maps: no folder at ${gone}`]);
    });

    it('SUPPORT-51: on the full list, a mark the pack shows is too high is a problem, not a note', () => {
        /* the sample pack says nothing of its items */
        const older = withMarks({
            'items.details': { state: 'yes', seen: 'a run' },
            'map.overworld': {
                state: 'yes',
                seen: 'a run',
                count: { have: 2, of: 2, from: 'the credits' },
            },
        });
        const said = 'items.details is "yes" but the pack shows "no"';
        expect(verifyWith(older).notes.join()).toContain(said);
        expect(verifyWith(older).problems).toEqual([]);
        const whole = compareWithCode(
            { ...older, featureList: 2 },
            { ...SAMPLE_CONTEXT, pack: packWithFoes },
            undefined,
        );
        expect(whole.problems).toContain(said);
        expect(whole.notes.join()).not.toContain(said);
        /* the code does count it, so it isn't among those that stand on what was seen */
        const uncounted = whole.unchecked.find(line => line.startsWith('no code counts'));
        expect(uncounted).toContain('map.overworld');
        expect(uncounted).not.toContain('items.details');
    });

    it('SUPPORT-51: fights said to start by chance fall where the given maps mark an enemy', () => {
        const id = 'map.enemies';
        const file = {
            ...withMarks({ [id]: { state: 'na' } }),
            notInGameReasons: { [id]: NOT_IN_GAME.fightsByChance.says },
        };
        const problems = (dir: string) => compareWithCode(file, SAMPLE_CONTEXT, dir).problems;
        expect(problems(maps([]))).toEqual([]);
        const dir = maps([]);
        markAnEnemy(dir);
        expect(problems(dir).join()).toContain('but the built maps mark an enemy: Imp');
    });

    it('SUPPORT-62: a "no" on routes beside a player on a map falls where the given maps hold a pin', () => {
        const file = withMarks({
            'map.routes': { state: 'no' },
            'map.playerPosition': { state: 'yes', seen: 'a run' },
        });
        const dir = maps([]);
        markAnEnemy(dir);
        const said = 'map.routes is "no", but the app draws a straight line';
        expect(compareWithCode(file, SAMPLE_CONTEXT, dir).problems.join()).toContain(said);
        const without = compareWithCode(file, SAMPLE_CONTEXT, undefined);
        expect(without.problems.join()).not.toContain(said);
        expect(without.unchecked.join()).toMatch(/not checked.*: map\.routes$/);
    });

    it('SUPPORT-62: maps given with no pin on any of them leave routes alone, and a pin of any kind counts', () => {
        const file = withMarks({
            'map.routes': { state: 'no' },
            'map.playerPosition': { state: 'yes', seen: 'a run' },
        });
        const said = 'map.routes is "no", but the app draws a straight line';
        /* the sample's built map holds no pin at all */
        const bare = compareWithCode(file, SAMPLE_CONTEXT, maps([]));
        expect(bare.problems.join()).not.toContain(said);
        expect(bare.unchecked.join()).not.toContain('map.routes');
        /* a pin of another kind than an enemy is a pin too */
        const dir = maps([]);
        markAnEnemy(dir);
        const manifest = path.join(dir, 'sample-game', 'manifest.json');
        const built = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        const layer = built.locations.keep.map.layers[0];
        /* a layer wants three pins: the enemy becomes a place of interest */
        for (const pin of layer.landmarks) pin.kind = pin.kind === 'enemy' ? 'poi' : pin.kind;
        fs.writeFileSync(manifest, JSON.stringify(built));
        expect(fs.readFileSync(manifest, 'utf8')).not.toContain('"enemy"');
        expect(compareWithCode(file, SAMPLE_CONTEXT, dir).problems.join()).toContain(said);
    });

    describe('SUPPORT-54: where the links of the given maps lead', () => {
        const yamlOnly = () =>
            gamesFolder({
                'plugin/sample-game/README.md': `---\n${SAMPLE_YAML}---\n${SAMPLE_BODY}`,
                'README.md': TOP,
            });
        const check = (folder: Folder, mapsDir: string) =>
            verifyOrWriteSupportDocs({
                gamesDir: folder.games,
                topReadmePath: folder.top,
                codeByGame: new Map([['sample-game', SAMPLE_CONTEXT]]),
                write: true,
                mapsDir,
            });
        const manifestOf = (dir: string) => path.join(dir, 'sample-game', 'manifest.json');

        it.each([
            ['with a support.json', () => fileFolder()],
            ['with only a README', yamlOnly],
        ])('a dead link is refused and a way out to no map is said, of a game %s', (_, folder) => {
            const dir = maps([]);
            markAnEnemy(dir);
            expect(check(folder(), dir).problems.join()).not.toContain('links in the built maps');
            const gate = '"opensPlace":"gone","links":[{"label":"Enter","to":"keep"}]';
            const text = fs.readFileSync(manifestOf(dir), 'utf8');
            fs.writeFileSync(manifestOf(dir), text.replace('"id":"d2"', `"id":"d2",${gate}`));
            const { problems, unchecked } = check(folder(), dir);
            expect(problems.join()).toContain(
                'sample-game: 1 links in the built maps lead to no pin of their floor: "d2" in keep to "keep"',
            );
            expect(unchecked.join()).toContain('"d2" in keep to "gone"');
        });

        it('maps that cannot be read are a problem, not passed over', () => {
            const dir = maps([]);
            fs.writeFileSync(manifestOf(dir), '{');
            expect(check(yamlOnly(), dir).problems.join()).toContain(
                "sample-game: its built maps can't be read",
            );
        });
    });

    it('SUPPORT-51: says how many a count leaves out, of a "yes" too', () => {
        const entries = [
            { id: 'a', name: 'First', mapCell: 'keep' },
            { id: 'b', name: 'Second' },
        ];
        const coins = { id: 'coins', title: 'Coins', noun: 'coin', entries };
        const catalogue = { ...SAMPLE_CONTEXT.pack.catalogue, collectibles: [coins] };
        const id = 'missions.collectiblesOnMap';
        const done = withMarks({ [id]: { state: 'yes', seen: 'a run' } });
        const ctx = { ...SAMPLE_CONTEXT, pack: { ...SAMPLE_CONTEXT.pack, catalogue } };
        expect(compareWithCode(done, ctx, undefined).unchecked).toContain(
            `${id} (yes) leaves out 1 rows that say no place`,
        );
    });

    it('SUPPORT-51: maps with no built plugin are refused', async () => {
        const { games, top } = fileFolder();
        const { problems } = await checkPluginSupport({
            gamesDir: games,
            topReadmePath: top,
            mapsDir: maps([]),
            log: () => undefined,
        });
        expect(problems).toEqual(['--maps needs --built: the built plugin']);
    });

    it('SUPPORT-51: the maps reach the check through the built plugin', async () => {
        const plugin = samplePlugin();
        dirs.push(plugin);
        const { games, top } = fileFolder(madeUp);
        const { problems } = await checkPluginSupport({
            gamesDir: games,
            topReadmePath: top,
            builtDir: plugin,
            mapsDir: maps(['logo']),
            log: () => undefined,
            now: () => 0,
        });
        expect(problems.join()).toContain('look.tabIcons says it has 5');
    });

    it('SUPPORT-01: needs no YAML on the README, and agrees with the code it is checked against', () => {
        const folder = fileFolder();
        const { problems, entries } = verify(folder, true);
        expect(problems).toEqual([]);
        expect(entries.map(e => e.support.gameId)).toEqual(['sample-game']);
        expect(fs.readFileSync(folder.top, 'utf8')).toContain(
            '[Sample Game](plugin/sample-game/README.md)',
        );
    });

    it('SUPPORT-01: fails a feature marked yes that the code does not have', () => {
        const file = sampleFile();
        const lying = {
            ...file,
            features: { ...file.features, 'missions.side': { state: 'yes' as const } },
        };
        const { problems } = verify(fileFolder(lying));
        expect(problems).toEqual([
            expect.stringMatching(
                /support\.json: panels\.missions\.side \(true\) disagrees with side missions/,
            ),
        ]);
    });

    it('SUPPORT-24: a partial feature the pack has passes the check, and one it does not have fails', () => {
        const file = sampleFile();
        const partial = (id: string, state: 'partial' | 'no') => ({
            ...file,
            features: { ...file.features, [id]: { state, note: 'On a few pages' } },
        });
        /* the pack has chips: "partial" says some of it is there, so the flag is true */
        expect(verify(fileFolder(partial('chat.suggestions', 'partial')), true).problems).toEqual(
            [],
        );
        expect(verify(fileFolder(partial('chat.suggestions', 'no'))).problems).toEqual([
            expect.stringMatching(/panels\.ai\.chips \(false\) != catalogue\.chips \(true\)/),
        ]);
    });

    it('SUPPORT-39: fails a yes the pack shows only as partial, naming the id', () => {
        const oneChip = {
            ...SAMPLE_CONTEXT,
            pack: {
                ...SAMPLE_CONTEXT.pack,
                catalogue: {
                    ...SAMPLE_CONTEXT.pack.catalogue,
                    chips: SAMPLE_CONTEXT.pack.catalogue.chips.slice(0, 1),
                },
            },
        };
        const folder = fileFolder();
        const { problems } = verifyOrWriteSupportDocs({
            gamesDir: folder.games,
            topReadmePath: folder.top,
            codeByGame: new Map([['sample-game', oneChip]]),
        });
        expect(problems).toEqual([
            expect.stringMatching(
                /support\.json: chat\.suggestions is "yes" but the pack shows only "partial"/,
            ),
        ]);
    });

    it('SUPPORT-40: reports a mismatch on any other counted id as a note, and fails nothing', () => {
        const file = sampleFile();
        /* the sample's pack has no picture of any item: a record saying yes is a note only */
        const claiming = {
            ...file,
            features: {
                ...file.features,
                'items.gamePictures': { state: 'yes' as const, seen: 'looked at' },
            },
        };
        const { problems, notes } = verify(fileFolder(claiming, readmeWithBlock(claiming)), true);
        expect(problems).toEqual([]);
        expect(notes).toContain(
            'plugin/sample-game/support.json: items.gamePictures is "yes" but the pack shows "no"',
        );
    });

    it("SUPPORT-41: a record that marks rotate no is left alone: a game's file says whether its map turns", () => {
        const file = sampleFile();
        const rotateNo = {
            ...file,
            features: { ...file.features, 'map.rotate': { state: 'no' as const } },
        };
        const { problems, notes } = verify(fileFolder(rotateNo, readmeWithBlock(rotateNo)), true);
        expect(problems).toEqual([]);
        expect(notes.filter(n => n.includes('map.rotate'))).toEqual([]);
    });

    it('SUPPORT-01: still holds the README to its five sections and its Limitations', () => {
        const folder = fileFolder(
            sampleFile(),
            insertGameSupportBlock('# Sample Game\n\n## Map\n', sampleFile()),
        );
        const { problems } = verify(folder);
        expect(problems.some(p => p.includes('missing required section "## Limitations"'))).toBe(
            true,
        );
    });

    it('SUPPORT-01: fails a file whose game is not the folder it is in, and one that is not valid', () => {
        const wrongId = { ...sampleFile(), gameId: 'other-game' };
        expect(verify(fileFolder(wrongId)).problems).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/support\.json: gameId "other-game" != folder "sample-game"/),
            ]),
        );
        const broken = gamesFolder({
            'plugin/sample-game/support.json': '{"gameId":"sample-game"}',
            'plugin/sample-game/README.md': SAMPLE_BODY,
            'README.md': TOP,
        });
        expect(verify(broken).problems).toEqual([
            expect.stringMatching(/support\.json: invalid support\.json: /),
        ]);
    });

    it('SUPPORT-02: reads the README YAML while there is no file, and says so', () => {
        const folder = gamesFolder({
            'plugin/sample-game/README.md': SAMPLE_README,
            'README.md': TOP,
        });
        const { problems, entries, reads } = verify(folder, true);
        expect(problems).toEqual([]);
        expect(entries[0]?.source).toBe('readme');
        expect(reads).toEqual(['sample-game: read the YAML in plugin/sample-game/README.md']);
    });

    it('SUPPORT-02: reads the file when both exist, ignores the YAML, and says so', () => {
        const file = sampleFile();
        /* the YAML here would fail the check (side missions it claims the pack lacks) */
        const lyingYaml = SAMPLE_YAML.replace('side: false', 'side: true');
        const readme = insertGameSupportBlock(`---\n${lyingYaml}\n---\n\n${SAMPLE_BODY}`, file);
        const { problems, entries, reads } = verify(fileFolder(file, readme), true);
        expect(problems).toEqual([]);
        expect(entries[0]?.source).toBe('support.json');
        expect(reads).toEqual([
            'sample-game: read plugin/sample-game/support.json (the YAML in plugin/sample-game/README.md is ignored)',
        ]);
    });

    it('SUPPORT-08: fails a README block that is out of date, and --write brings it up to date', () => {
        const file = sampleFile();
        const stale = readmeWithBlock({ ...file, displayName: 'Old Name' });
        const folder = fileFolder(file, stale);
        expect(verify(folder).problems).toEqual([
            expect.stringMatching(
                /plugin\/sample-game\/README\.md: support block is out of date \(rerun with --write/,
            ),
        ]);
        expect(verify(folder, true).problems).toEqual([]);
        expect(
            fs.readFileSync(path.join(folder.games, 'sample-game/README.md'), 'utf8'),
        ).not.toContain('Old Name');
        expect(verify(folder).problems).toEqual([]);
    });

    it('SUPPORT-08: fails a README with no block, naming the command that makes one', () => {
        const folder = fileFolder(sampleFile(), SAMPLE_BODY);
        expect(verify(folder, true).problems).toEqual([
            expect.stringMatching(
                /README\.md: missing .*game-support:start.*mabel-plugin move-support/,
            ),
        ]);
    });

    it('SUPPORT-08: finds a one-game plugin whose file and README sit in the games folder itself', () => {
        const file = sampleFile();
        const folder = gamesFolder({
            'plugin/support.json': recordText(file),
            'plugin/README.md': readmeWithBlock(file),
            'README.md': TOP,
        });
        const { problems, entries } = verify(folder, true);
        expect(problems).toEqual([]);
        expect(entries.map(e => e.gameId)).toEqual(['sample-game']);
    });
});

describe('SUPPORT-21: a game id is a folder name', () => {
    it('refuses an id that is a path, and reads nothing outside the games folder', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-support-'));
        dirs.push(dir);
        fs.mkdirSync(path.join(dir, 'plugin'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'x'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'x/README.md'), SAMPLE_README);
        fs.writeFileSync(
            path.join(dir, 'README.md'),
            `${SUPPORT_TABLE_START}\n${SUPPORT_TABLE_END}\n`,
        );
        for (const id of ['../x', 'a/b', 'a\\b', '..', '.hidden']) {
            const result = verifyOrWriteSupportDocs({
                gamesDir: path.join(dir, 'plugin'),
                topReadmePath: path.join(dir, 'README.md'),
                expectedGameIds: [id],
                write: true,
            });
            expect(result.problems, id).toEqual([
                `${id}: not a plain folder name (no /, \\ or .., no leading dot)`,
            ]);
            expect(result.entries, id).toEqual([]);
        }
        expect(fs.readFileSync(path.join(dir, 'x/README.md'), 'utf8')).toBe(SAMPLE_README);
    });

    it('SUPPORT-13: a playthrough dated after today is a problem of the check', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-support-'));
        dirs.push(dir);
        const file = {
            ...fileFromSupport(GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML))),
            playthrough: { date: '2026-12-30' },
        };
        fs.mkdirSync(path.join(dir, 'plugin/sample-game'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'plugin/sample-game/support.json'), JSON.stringify(file));
        fs.writeFileSync(
            path.join(dir, 'plugin/sample-game/README.md'),
            insertGameSupportBlock(SAMPLE_BODY, file, '2026-12-30'),
        );
        fs.writeFileSync(
            path.join(dir, 'README.md'),
            `${SUPPORT_TABLE_START}\n${SUPPORT_TABLE_END}\n`,
        );
        const check = (today: string) =>
            verifyOrWriteSupportDocs({
                gamesDir: path.join(dir, 'plugin'),
                topReadmePath: path.join(dir, 'README.md'),
                write: true,
                today,
            }).problems.filter(p => p.includes('future'));
        expect(check('2026-12-30')).toEqual([]);
        expect(check('2026-12-26')).toEqual([
            'plugin/sample-game/support.json: playthrough.date 2026-12-30 is in the future (today is 2026-12-26)',
        ]);
    });
});
