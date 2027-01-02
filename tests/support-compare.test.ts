import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    compareRecords,
    gather,
    readRecord,
    recordPaths,
    reportLines,
    similarity,
    type CompareGame,
} from '../tools/support-compare.mjs';

/* One comparison over every plugin's support records (SUPPORT-57). */

const LINE = 'A straight line runs from the player to any pin of their place.';
const record = (gameId: string, features: Record<string, { state: string; note?: string }>) =>
    JSON.stringify({ gameId, title: gameId.toUpperCase(), features });
const game = (gameId: string, state: string, note: string): CompareGame =>
    readRecord(record(gameId, { 'map.routes': { state, note } }), gameId);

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

describe('SUPPORT-57: the comparison over all support records', () => {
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
                note: LINE,
                marks: { partial: ['SNES'], no: ['PIKMIN', 'RE4'] },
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
            `${dir}: plugin/b/README.md keeps its marks in a table`,
        ]);
    });

    it('reads a pinned release through gh when it is not built here', () => {
        const asked: string[][] = [];
        const gh = (args: string[]): string => {
            asked.push(args);
            return args.includes('-q')
                ? 'plugin/a/support.json\nplugin/b/README.md'
                : record('a', { 'map.routes': { state: 'partial', note: LINE } });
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
        expect(read.unread).toEqual(['snes@v1.0.0: plugin/b/README.md keeps its marks in a table']);
    });
});
