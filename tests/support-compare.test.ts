import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    SIMILAR_AT,
    compareRecords,
    gather,
    parseArgs,
    readRecord,
    readRelease,
    run,
    recordPaths,
    reportLines,
    similarity,
    type CompareGame,
} from '../tools/support-compare.mjs';

/* One comparison over every plugin's support records (SUPPORT-63). */

const LINE = 'A straight line runs from the player to any pin of their place.';
const record = (gameId: string, features: Record<string, { state: string; note?: string }>) =>
    JSON.stringify({ gameId, title: gameId.toUpperCase(), features });
const game = (
    gameId: string,
    state: string,
    note: string,
    where: { plugin?: string; origin?: string } = {},
): CompareGame => {
    const { plugin = 'snes', origin = 'release' } = where;
    const text = record(gameId, { 'map.routes': { state, note } });
    return readRecord(text, `${plugin}/${gameId}`, plugin, origin);
};

const PIN = { id: 'snes', repo: 'x/y', version: '1.0.0' };
const NO_DIST = path.join(os.tmpdir(), 'support-compare-none');
const tree = (paths: string[], truncated = false) =>
    JSON.stringify({ truncated, tree: paths.map(file => ({ path: file })) });

const folders: string[] = [];
afterEach(() => {
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function folderWith(files: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'support-compare-'));
    folders.push(dir);
    for (const [name, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
}

describe('SUPPORT-63: the comparison over all support records', () => {
    it('lists the feature, the note and the games under each mark where one note stands beside two marks', () => {
        const games = [
            game('snes', 'partial', LINE),
            game('pikmin', 'no', LINE),
            game('re4', 'no', 'A straight line runs from the player to any pin of the place.'),
        ];
        const { findings } = compareRecords(games);
        expect(findings).toEqual([
            {
                feature: 'map.routes',
                /* the first of the notes in sorted order stands for them */
                note: 'A straight line runs from the player to any pin of the place.',
                marks: { no: ['PIKMIN', 'RE4'], partial: ['SNES'] },
            },
        ]);
    });

    it('leaves alone notes that differ, the same mark under one note, and entries with no note', () => {
        const games = [
            game('one', 'partial', LINE),
            game('two', 'no', 'Doors open by themselves, with every switch already pressed.'),
            game('three', 'partial', LINE),
            game('four', 'no', ''),
        ];
        const result = compareRecords(games);
        expect(result.findings).toEqual([]);
        expect(result.compared).toBe(2);
    });

    it('measures notes by the words they share', () => {
        expect(similarity(LINE, LINE)).toBe(1);
        expect(similarity(LINE, 'Nothing here is alike at all')).toBe(0);
        expect(similarity('', '')).toBe(0);
    });

    it('says when it found nothing to compare, apart from nothing that differs', () => {
        const read = { games: [], unread: [] };
        const alone = compareRecords([game('only', 'no', LINE)]);
        expect(reportLines(alone, read).join('\n')).toContain('nothing to compare');
        const same = compareRecords([game('a', 'no', LINE), game('b', 'no', LINE)]);
        const lines = reportLines(same, read).join('\n');
        expect(lines).toContain('no note stands beside different marks');
        expect(lines).not.toContain('nothing to compare');
    });

    it('sorts a folder into records read and READMEs that keep their marks in a table', () => {
        expect(
            recordPaths([
                'plugin/a/support.json',
                'plugin/a/README.md',
                'plugin/b/README.md',
                'README.md',
                'plugin/node_modules/x/support.json',
            ]),
        ).toEqual({ records: ['plugin/a/support.json'], tables: ['plugin/b/README.md'] });
    });

    it('reads a folder given, names what it could not read, and says when a pin cannot be read offline', () => {
        const dir = folderWith({
            'plugin/a/support.json': record('a', { 'map.routes': { state: 'no', note: LINE } }),
            'plugin/b/README.md': '# a table',
        });
        const pin = { id: 'snes', repo: 'x/y', version: '1.0.0' };
        const read = gather({
            pins: [pin],
            dirs: [dir],
            offline: true,
            distDir: path.join(dir, 'no-dist'),
            gh: () => {
                throw new Error('offline must not ask the network');
            },
        });
        expect(read.games.map(read1 => read1.gameId)).toEqual(['a']);
        expect(read.unread).toEqual([
            'snes: not built here, and --offline',
            `${dir}: the game "b" (plugin/b/README.md) keeps its marks in a table`,
        ]);
    });

    it('reads a pinned release through gh when it is not built here', () => {
        const asked: string[][] = [];
        const gh = (args: string[]): string => {
            asked.push(args);
            return args.includes('-H')
                ? record('a', { 'map.routes': { state: 'partial', note: LINE } })
                : tree(['plugin/a/support.json', 'plugin/b/README.md']);
        };
        const read = gather({
            pins: [{ id: 'snes', repo: 'x/y', version: '1.0.0' }],
            dirs: [],
            offline: false,
            distDir: path.join(os.tmpdir(), 'support-compare-none'),
            gh,
        });
        expect(read.games.map(found => found.source)).toEqual([
            'snes@v1.0.0: plugin/a/support.json',
        ]);
        expect(read.unread).toEqual([
            'snes@v1.0.0: the game "b" (plugin/b/README.md) keeps its marks in a table',
        ]);
    });

    it('stops loudly on a release whose file list GitHub cut short', () => {
        const gh = () => tree(['plugin/a/support.json'], true);
        expect(() => readRelease(PIN, gh)).toThrow(/cut its file list short/);
        const said: string[] = [];
        const code = run([], { pins: [PIN], distDir: NO_DIST, gh, log: line => said.push(line) });
        expect(code).toBe(2);
        expect(said.join('\n')).toContain('cut its file list short');
    });

    describe('which notes are one note', () => {
        /* four of seven words shared, just under SIMILAR_AT; three of five, exactly at it */
        const BASE = 'alpha bravo charlie delta echo';
        const BELOW = 'alpha bravo charlie delta foxtrot golf';
        const AT = 'alpha bravo charlie foxtrot';
        const AT_BASE = 'alpha bravo charlie delta';

        it('puts the cut at SIMILAR_AT: a note just below it is another note, one at it is the same', () => {
            expect(SIMILAR_AT).toBe(0.6);
            expect(similarity(BASE, BELOW)).toBeCloseTo(4 / 7);
            expect(similarity(AT_BASE, AT)).toBe(0.6);
            const apart = [game('one', 'yes', BASE), game('two', 'no', BELOW)];
            expect(compareRecords(apart).findings).toEqual([]);
            expect(compareRecords(apart).compared).toBe(0);
            const together = [game('one', 'yes', AT_BASE), game('two', 'no', AT)];
            expect(compareRecords(together).findings).toHaveLength(1);
        });

        it('gives one finding for a chain, whichever order the notes are read in', () => {
            /* first ~ second, second ~ third, first !~ third */
            const first = 'alpha bravo charlie delta echo';
            const second = 'alpha bravo charlie delta foxtrot';
            const third = 'alpha bravo charlie golf foxtrot';
            expect(similarity(first, second)).toBeGreaterThanOrEqual(SIMILAR_AT);
            expect(similarity(second, third)).toBeGreaterThanOrEqual(SIMILAR_AT);
            expect(similarity(first, third)).toBeLessThan(SIMILAR_AT);
            const games = [
                game('a', 'yes', first),
                game('b', 'no', second),
                game('c', 'yes', third),
            ];
            const orders = [
                [0, 1, 2],
                [2, 1, 0],
                [1, 0, 2],
                [0, 2, 1],
                [2, 0, 1],
                [1, 2, 0],
            ];
            const found = orders.map(order => compareRecords(order.map(at => games[at])));
            for (const result of found) expect(result).toEqual(found[0]);
            expect(found[0].findings).toEqual([
                {
                    feature: 'map.routes',
                    note: first,
                    marks: { no: ['B'], yes: ['A', 'C'] },
                },
            ]);
        });
    });

    describe('which game is which', () => {
        it('counts two games of one title in two plugins as two, and tells them apart', () => {
            const games = [
                game('one', 'yes', LINE, { plugin: 'snes' }),
                game('other', 'no', LINE, { plugin: 'ps1' }),
            ].map(found => ({ ...found, title: 'Same Title' }));
            const { findings, games: count } = compareRecords(games);
            expect(count).toBe(2);
            expect(findings).toEqual([
                {
                    feature: 'map.routes',
                    note: LINE,
                    marks: { no: ['Same Title (ps1)'], yes: ['Same Title (snes)'] },
                },
            ]);
        });

        it('counts the same game read twice once, and lets the branch win over the release', () => {
            const release = game('zelda', 'yes', LINE, { origin: 'release' });
            const branch = game('zelda', 'no', LINE, { origin: 'branch' });
            const other = game('mario', 'no', LINE, { origin: 'release' });
            for (const order of [
                [release, branch, other],
                [branch, release, other],
            ]) {
                const result = compareRecords(order);
                expect(result.games).toBe(2);
                /* the branch says no, as mario does: nothing differs */
                expect(result.findings).toEqual([]);
                expect(result.notes).toEqual([
                    'snes/zelda: the branch wins over the release, snes/zelda is dropped for snes/zelda',
                ]);
                expect(reportLines(result, { unread: [] }).join('\n')).toContain('read once:');
            }
            /* alone, the one game is nothing to compare with */
            expect(compareRecords([release, branch]).compared).toBe(0);
        });

        it('reads a --dir branch as the plugin it is named for, and drops the release record of its game', () => {
            const dir = folderWith({
                'snes/plugin/zelda/support.json': record('zelda', {
                    'map.routes': { state: 'no', note: LINE },
                }),
            });
            const branch = path.join(dir, 'snes');
            const gh = (args: string[]): string =>
                args.includes('-H')
                    ? record('zelda', { 'map.routes': { state: 'yes', note: LINE } })
                    : tree(['plugin/zelda/support.json']);
            const read = gather({
                pins: [PIN],
                dirs: [branch],
                offline: false,
                distDir: NO_DIST,
                gh,
            });
            expect(read.games.map(found => [found.plugin, found.origin])).toEqual([
                ['snes', 'release'],
                ['snes', 'branch'],
            ]);
            const result = compareRecords(read.games);
            expect(result.games).toBe(1);
            expect(result.notes).toHaveLength(1);
        });
    });

    describe('the flags and the exit code', () => {
        const said: string[] = [];
        const deps = (gh: (args: string[]) => string = () => '') => ({
            pins: [PIN],
            distDir: NO_DIST,
            gh,
            log: (line: string) => said.push(line),
        });
        afterEach(() => said.splice(0));
        const twoGames = (first: string, second: string) => (args: string[]) =>
            args.includes('-H')
                ? record(args[1].includes('contents/a') ? 'a' : 'b', {
                      'map.routes': {
                          state: args[1].includes('contents/a') ? first : second,
                          note: LINE,
                      },
                  })
                : tree(['a/support.json', 'b/support.json']);

        it('refuses an unknown flag, and a --dir with no folder, with the usage and 2', () => {
            for (const args of [['--ofline'], ['--dir'], ['--dir', '--offline'], ['x']]) {
                said.length = 0;
                expect(run(args, deps())).toBe(2);
                expect(said.join('\n')).toContain('usage: node tools/support-compare.mjs');
            }
            expect(parseArgs(['--dir', 'x', '--offline'])).toEqual({
                dirs: [path.resolve('x')],
                offline: true,
            });
        });

        it('exits 1 for a finding, 0 for something compared that agrees', () => {
            expect(run([], deps(twoGames('yes', 'no')))).toBe(1);
            expect(said.join('\n')).toContain('map.routes');
            expect(run([], deps(twoGames('no', 'no')))).toBe(0);
        });

        it('exits 2, saying so at the end, when every pin is unbuilt offline or nothing was compared', () => {
            expect(run(['--offline'], deps())).toBe(2);
            expect(said.at(-1)).toBe('incomplete: 1 sources were not read');
            expect(said.join('\n')).toContain('nothing to compare');
            said.length = 0;
            expect(
                run(
                    [],
                    deps(() => tree([])),
                ),
            ).toBe(2);
            expect(said.join('\n')).toContain('nothing to compare');
        });

        it('says what was not read at the end even when something was compared', () => {
            const dir = folderWith({
                'a/support.json': record('a', { 'map.routes': { state: 'no', note: LINE } }),
                'b/support.json': record('b', { 'map.routes': { state: 'no', note: LINE } }),
                'c/README.md': '# table',
            });
            expect(run(['--dir', dir, '--offline'], deps())).toBe(0);
            expect(said.at(-1)).toBe('incomplete: 2 sources were not read');
        });
    });
});
