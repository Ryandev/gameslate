import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SupportFile } from '../game-support/support-file.js';
import { NOT_IN_GAME } from '../game-support/full-list/not-in-game.js';
import { sampleFile } from '../game-support/testing/sample-file.js';
import { readBuiltGame } from './built-game.js';
import { openLists } from './open-list.js';
import { folderOf, markAnEnemy, sampleMaps, samplePlugin } from './testing/sample-plugin.js';

/* `mabel-plugin open-list` on a built plugin and a folder of built maps (SUPPORT-52). */

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const kept = (dir: string): string => {
    dirs.push(dir);
    return dir;
};
const folder = (files: Record<string, unknown>) => kept(folderOf(files));
const maps = (icons: string[]) => kept(sampleMaps(icons));
const run = ({
    record = sampleFile(),
    ...more
}: { record?: SupportFile; mapsDir?: string; game?: string } = {}) =>
    openLists({
        gamesDir: folder({ 'sample-game/support.json': record }),
        builtDir: kept(samplePlugin()),
        log: () => undefined,
        now: () => 0,
        ...more,
    });
const textOf = async (more?: Parameters<typeof run>[0]) => {
    const result = await run(more);
    return 'problem' in result ? `refused: ${result.problem}` : result.lines.join('\n');
};

describe('open-list', () => {
    it('SUPPORT-52: counts the built maps when it is given them', async () => {
        const text = await textOf({ mapsDir: maps(['logo']) });
        expect(text).toMatch(/\(look\.logo\).*\n.*\n\s+can be answered "yes"/);
        expect(text).not.toContain('No built maps');
        expect(await textOf({ mapsDir: maps([]) })).toMatch(
            /\(look\.logo\).*\n.*\n\s+can be answered "no"/,
        );
    });

    it('SUPPORT-52: says so when there are no built maps, and counts nothing that needs them', async () => {
        const text = await textOf();
        expect(text).toContain('No built maps were given');
        expect(text).toMatch(/\(look\.logo\): not answered\n.*\n(?!.*can be answered)/);
    });

    it('SUPPORT-52: names a mark that is higher than the code finds, which no open feature shows', async () => {
        const base = sampleFile();
        const logo = { state: 'yes' as const, seen: 'a run' };
        const record = { ...base, features: { ...base.features, 'look.logo': logo } };
        const text = await textOf({ record, mapsDir: maps([]) });
        expect(text).toContain('Marked higher than the code finds:\n  look.logo is "yes"');
        expect(await textOf({ record, mapsDir: maps(['logo']) })).not.toContain('look.logo is');
        /* which the command ends on: 1 when anything is */
        expect(await run({ record, mapsDir: maps([]) })).toMatchObject({ isTooHigh: true });
        expect(await run({ record, mapsDir: maps(['logo']) })).toMatchObject({ isTooHigh: false });
        expect(await run({ record })).toMatchObject({ isTooHigh: false });
    });

    it('SUPPORT-52: tells what a count leaves out, and fights by chance beside a marked enemy', async () => {
        const base = sampleFile();
        const record = {
            ...base,
            features: { ...base.features, 'map.enemies': { state: 'na' as const } },
            notInGameReasons: { 'map.enemies': NOT_IN_GAME.fightsByChance.says },
        };
        const dir = maps([]);
        const before = await textOf({ record, mapsDir: dir });
        expect(before).toContain('Left out of a count:\n  missions.collectiblesOnMap');
        expect(before).not.toContain('mark an enemy');
        markAnEnemy(dir);
        expect(await textOf({ record, mapsDir: dir })).toContain(
            'the built maps mark an enemy: Imp',
        );
    });

    it('SUPPORT-55: prints the parts of a yes for a built game, and what it lacks does not end the command on 1', async () => {
        const base = sampleFile();
        const features = {
            ...base.features,
            'ref.enemyPictures': { state: 'yes' as const, seen: 'a run' },
        };
        const text = await textOf({ record: { ...base, features } });
        expect(text).toMatch(/^.* open, \d+ more (is|are) yes with something missing, \d+ more/);
        expect(text).toMatch(/Yes, with no count[^]*\(ref\.enemyPictures\): --maps counts it/);
        /* the maps were read, and the command says so to the list */
        const withMaps = await textOf({ record: { ...base, features }, mapsDir: maps([]) });
        expect(withMaps).not.toContain('--maps counts it');
        expect(await run({ record: { ...base, features } })).toMatchObject({ isTooHigh: false });
    });

    it('SUPPORT-52: a folder of maps that is not there is a refusal, and one without the game says so', async () => {
        const gone = path.join(maps([]), 'mistyped');
        expect(await textOf({ mapsDir: gone })).toBe(`refused: --maps: no folder at ${gone}`);
        const other = await textOf({ mapsDir: folder({ 'other-game/manifest.json': {} }) });
        expect(other).toContain('The --maps folder has no built maps of this game');
    });

    it('SUPPORT-52: a game the plugin lacks is a refusal', async () => {
        expect(await textOf({ game: 'other' })).toContain(
            'refused: the plugin has no game "other"',
        );
    });

    it('SUPPORT-50: reads a build with its enemy list, and refuses a folder that is no build', () => {
        const dir = path.join(maps(['logo']), 'sample-game');
        const built = readBuiltGame(dir, { actorNotes: { file: 'notes/foes.json' } });
        expect(Object.keys(built.actorNotes ?? {})).toEqual(['imp']);
        expect(readBuiltGame(dir, {}).actorNotes).toBeNull();
        expect(() => readBuiltGame(folder({}), {})).toThrow('manifest.json');
    });
});
