import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { format } from 'prettier';
import { afterEach, describe, expect, it } from 'vitest';
import { GameSupportSchema } from '../game-support/game-support-schema.js';
import { supportFromFile } from '../game-support/support-file.js';
import { parseSupportFile } from '../game-support/support-file-schema.js';
import { GAME_SUPPORT_START } from '../game-support/support-render.js';
import { SAMPLE_BODY, SAMPLE_README, SAMPLE_YAML } from '../game-support/testing/sample-game.js';
import { parseSupportYaml } from '../game-support/yaml.js';
import { moveSupportToFiles } from './move-support.js';

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function plugin(files: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-move-support-'));
    dirs.push(dir);
    for (const [name, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
}

const read = (dir: string, name: string): string => fs.readFileSync(path.join(dir, name), 'utf8');

describe('moving a README’s YAML into support.json', () => {
    it('SUPPORT-09: writes the file from the YAML: true is yes, false is no, and every other id no', () => {
        const dir = plugin({ 'plugin/sample-game/README.md': SAMPLE_README });
        const result = moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        expect(result.problems).toEqual([]);
        expect(result.moved).toEqual(['sample-game']);
        const file = parseSupportFile(read(dir, 'plugin/sample-game/support.json'));
        expect(file.features['map.rotate']?.state).toBe('yes');
        expect(file.features['map.tilt3d']?.state).toBe('no');
        /* an id the YAML has no flag for starts as no, and what the app gives is yes */
        expect(file.features['map.hybrid']).toEqual({ state: 'no' });
        expect(file.features['map.notes']).toEqual({ state: 'yes' });
        /* a yes no pack can show says where it came from */
        expect(file.features['map.rotate']?.seen).toMatch(/README's YAML/);
        expect(file.pictures).toEqual([]);
        expect(file.links).toEqual([]);
        /* nothing it can't know is made up */
        expect(file.tested).toBeUndefined();
        expect(supportFromFile(file)).toEqual(
            GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML)),
        );
    });

    it('SUPPORT-09: takes the YAML off the README and puts the generated block under its title', () => {
        const dir = plugin({ 'plugin/sample-game/README.md': SAMPLE_README });
        moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        const readme = read(dir, 'plugin/sample-game/README.md');
        expect(readme.startsWith('# Sample Game\n')).toBe(true);
        expect(readme).not.toContain('gameId:');
        expect(readme).toContain(GAME_SUPPORT_START);
        expect(readme).toContain('| [Sample Game](README.md) |');
        expect(readme).toContain('## Limitations');
        expect(readme.indexOf(GAME_SUPPORT_START)).toBeLessThan(readme.indexOf('## Builds'));
    });

    it('SUPPORT-09: run again changes nothing, byte for byte', () => {
        const dir = plugin({ 'plugin/sample-game/README.md': SAMPLE_README });
        moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        const before = [
            read(dir, 'plugin/sample-game/README.md'),
            read(dir, 'plugin/sample-game/support.json'),
        ];
        const again = moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        expect(again).toEqual({ moved: [], kept: [], skipped: [], toFill: [], problems: [] });
        expect([
            read(dir, 'plugin/sample-game/README.md'),
            read(dir, 'plugin/sample-game/support.json'),
        ]).toEqual(before);
    });

    it('SUPPORT-09: never overwrites a support.json that exists, and leaves that README alone', () => {
        const dir = plugin({
            'plugin/sample-game/README.md': SAMPLE_README,
            'plugin/sample-game/support.json': '{"hand":"edited"}\n',
        });
        const result = moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        expect(result).toEqual({
            moved: [],
            kept: ['sample-game'],
            skipped: [],
            toFill: [],
            problems: [],
        });
        expect(read(dir, 'plugin/sample-game/support.json')).toBe('{"hand":"edited"}\n');
        expect(read(dir, 'plugin/sample-game/README.md')).toBe(SAMPLE_README);
    });

    it('SUPPORT-26: a YAML with `items: partial` is written with an empty note and listed as to be filled in', () => {
        const dir = plugin({
            'plugin/sample-game/README.md': SAMPLE_README.replace('items: full', 'items: partial'),
        });
        const result = moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        expect(result.problems).toEqual([]);
        expect(result.moved).toEqual(['sample-game']);
        expect(result.toFill).toEqual(['sample-game: items.carried']);
        const json = JSON.parse(read(dir, 'plugin/sample-game/support.json')) as {
            features: Record<string, unknown>;
        };
        expect(json.features['items.carried']).toEqual({ state: 'partial', note: '' });
        /* the README is moved too, and the check refuses the record until the note is written */
        expect(read(dir, 'plugin/sample-game/README.md')).toContain(GAME_SUPPORT_START);
        expect(() => parseSupportFile(read(dir, 'plugin/sample-game/support.json'))).toThrow(
            /items\.carried\.note/,
        );
    });

    it('SUPPORT-09: reports a README whose YAML is wrong and writes nothing for it', () => {
        const dir = plugin({
            'plugin/sample-game/README.md': SAMPLE_README.replace(
                'status: done',
                'status: finished',
            ),
        });
        const result = moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        expect(result.moved).toEqual([]);
        expect(result.problems).toEqual([
            expect.stringMatching(
                /sample-game\/README\.md: invalid support frontmatter: map\.status/,
            ),
        ]);
        expect(fs.existsSync(path.join(dir, 'plugin/sample-game/support.json'))).toBe(false);
        expect(read(dir, 'plugin/sample-game/README.md')).toContain('status: finished');
    });

    it('SUPPORT-09: moves a one-game plugin whose README sits in the games folder, and every game of several', () => {
        const one = plugin({ 'plugin/README.md': SAMPLE_README });
        expect(moveSupportToFiles({ gamesDir: path.join(one, 'plugin') }).moved).toEqual([
            'sample-game',
        ]);
        expect(fs.existsSync(path.join(one, 'plugin/support.json'))).toBe(true);
        const two = plugin({
            'plugin/sample-game/README.md': SAMPLE_README,
            'plugin/second-game/README.md': SAMPLE_README.replaceAll(
                'sample-game',
                'second-game',
            ).replace('title: Sample Game', 'title: Second Game'),
        });
        expect(moveSupportToFiles({ gamesDir: path.join(two, 'plugin') }).moved).toEqual([
            'sample-game',
            'second-game',
        ]);
    });

    it('SUPPORT-09: writes the file as prettier would, so a repo that formats its JSON stays clean', async () => {
        const dir = plugin({ 'plugin/sample-game/README.md': SAMPLE_README });
        moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        const text = read(dir, 'plugin/sample-game/support.json');
        expect(await format(text, { parser: 'json', tabWidth: 2, printWidth: 100 })).toBe(text);
    });

    it('SUPPORT-09: leaves a README with no YAML and no file alone, and says it skipped it', () => {
        const dir = plugin({ 'plugin/sample-game/README.md': SAMPLE_BODY });
        const result = moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        expect(result).toEqual({
            moved: [],
            kept: [],
            skipped: ['sample-game'],
            toFill: [],
            problems: [],
        });
        expect(read(dir, 'plugin/sample-game/README.md')).toBe(SAMPLE_BODY);
    });

    it('SUPPORT-09: a game whose YAML names another game than its folder is refused and nothing is written', () => {
        const dir = plugin({ 'plugin/other-folder/README.md': SAMPLE_README });
        const result = moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
        expect(result.moved).toEqual([]);
        expect(result.problems).toEqual([
            expect.stringMatching(
                /other-folder\/README\.md: .*"sample-game" != folder "other-folder"/,
            ),
        ]);
        expect(fs.existsSync(path.join(dir, 'plugin/other-folder/support.json'))).toBe(false);
        expect(read(dir, 'plugin/other-folder/README.md')).toBe(SAMPLE_README);
    });

    it('SUPPORT-09: a README that cannot be written leaves no support.json behind', () => {
        const dir = plugin({ 'plugin/sample-game/README.md': SAMPLE_README });
        const readme = path.join(dir, 'plugin/sample-game/README.md');
        fs.chmodSync(readme, 0o444);
        try {
            if (process.getuid?.() === 0) return;
            const result = moveSupportToFiles({ gamesDir: path.join(dir, 'plugin') });
            expect(result.moved).toEqual([]);
            expect(result.problems).toHaveLength(1);
            expect(fs.existsSync(path.join(dir, 'plugin/sample-game/support.json'))).toBe(false);
            expect(read(dir, 'plugin/sample-game/README.md')).toBe(SAMPLE_README);
        } finally {
            fs.chmodSync(readme, 0o644);
        }
    });
});
