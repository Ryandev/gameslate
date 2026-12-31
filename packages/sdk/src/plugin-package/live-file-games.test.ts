import { describe, expect, it } from 'vitest';
import { liveFileFor } from './live-file.js';

describe('GAMECODE-01: a game with a live file of its own runs that file', () => {
    const code = { file: 'live.js', sha256: 'a'.repeat(64) };
    const live = (file: string, c: string) => ({ file, sha256: c.repeat(64) });

    it("GAMECODE-01: each game's file is its own, and a plugin by game has no other", () => {
        const manifest = {
            games: [
                { id: 'game-a', live: live('a.js', 'b') },
                { id: 'game-b', live: live('b.js', 'c') },
            ],
        };
        expect(liveFileFor(manifest, 'game-a')).toEqual(live('a.js', 'b'));
        expect(liveFileFor(manifest, 'game-b')).toEqual(live('b.js', 'c'));
    });

    it('GAMECODE-01: a game with none of its own, in a one-file plugin, runs the code', () => {
        expect(liveFileFor({ code, games: [{ id: 'game-a' }] }, 'game-a')).toEqual(code);
    });

    it('GAMECODE-01: a plugin by game asked for a game it does not list throws, naming the game', () => {
        const manifest = { games: [{ id: 'game-a', live: live('a.js', 'b') }] };
        expect(() => liveFileFor(manifest, 'nobody')).toThrow(/nobody has no live file/);
    });
});
