import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { addGame } from '../tools/registry-game.js';

/* A throwaway registry with one existing game. */
function registry(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-registry-'));
    fs.mkdirSync(path.join(dir, 'games', 'old-game'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'games', 'old-game', 'manifest.json'), '{}\n');
    fs.writeFileSync(
        path.join(dir, 'index.json'),
        JSON.stringify({ schemaVersion: 1, games: { 'old-game': { title: 'Old' } } }),
    );
    return dir;
}

const SPEC = {
    id: 'new-game',
    title: 'New Game',
    subtitle: 'In an emulator, with your own US ROM',
    romIds: ['NXXE.0'],
    capabilities: ['location', 'stats'],
    locations: { menus: { name: 'Menus' }, 'level-1': { name: 'Level 1' } },
};

const read = (dir: string, file: string): unknown =>
    JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const sha = (dir: string, file: string) =>
    createHash('sha256')
        .update(fs.readFileSync(path.join(dir, file)))
        .digest('hex');

describe('registry-add-game', () => {
    it('writes the manifest, empty hints and the index entry, keeping the other games', () => {
        const dir = registry();
        addGame(dir, SPEC);
        expect(read(dir, 'games/new-game/manifest.json')).toMatchObject({
            gameId: 'new-game',
            requiresStateSchema: 2,
            locations: { 'level-1': { name: 'Level 1' } },
        });
        expect(read(dir, 'games/new-game/hints.json')).toEqual({
            schemaVersion: 1,
            gameId: 'new-game',
            hints: [],
        });
        expect(read(dir, 'index.json')).toMatchObject({
            games: {
                'old-game': { title: 'Old' },
                'new-game': {
                    manifest: 'games/new-game/manifest.json',
                    romIds: ['NXXE.0'],
                    nativeBuilds: [],
                },
            },
        });
    });

    it('hashes what it wrote into channels.json, the index included', () => {
        const dir = registry();
        addGame(dir, SPEC);
        const files = (
            read(dir, 'channels.json') as {
                channels: { stable: { files: Record<string, string> } };
            }
        ).channels.stable.files;
        expect(files['games/new-game/manifest.json']).toBe(
            sha(dir, 'games/new-game/manifest.json'),
        );
        expect(files['index.json']).toBe(sha(dir, 'index.json'));
    });

    it('keeps hand-written hints when the game is added again', () => {
        const dir = registry();
        addGame(dir, SPEC);
        const hints = path.join(dir, 'games/new-game/hints.json');
        fs.writeFileSync(
            hints,
            JSON.stringify({ schemaVersion: 1, gameId: 'new-game', hints: [{ id: 'h' }] }),
        );
        addGame(dir, { ...SPEC, title: 'New Game (renamed)' });
        expect(read(dir, 'games/new-game/hints.json')).toMatchObject({ hints: [{ id: 'h' }] });
        expect(read(dir, 'index.json')).toMatchObject({
            games: { 'new-game': { title: 'New Game (renamed)' } },
        });
    });

    it('refuses a spec it cannot trust', () => {
        const dir = registry();
        expect(() => addGame(dir, { ...SPEC, id: 'Bad Id' })).toThrow();
        expect(() => addGame(dir, { ...SPEC, extra: true })).toThrow();
        expect(fs.existsSync(path.join(dir, 'games', 'Bad Id'))).toBe(false);
    });
});
