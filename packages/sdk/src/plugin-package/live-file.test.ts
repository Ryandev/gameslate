import { describe, expect, it } from 'vitest';
import { liveFileFor } from './live-file.js';

describe('GAMECODE-02: one function names the file that runs a game', () => {
    const code = { file: 'live.js', sha256: 'a'.repeat(64) };

    it.each([
        ['the first game', 'game-a'],
        ['another game', 'game-b'],
        ['a game the manifest does not list', 'nobody'],
    ])("GAMECODE-02: %s runs the manifest's code file", (_name, gameId) => {
        expect(liveFileFor({ code }, gameId)).toEqual(code);
    });

    it('GAMECODE-02: the answer is a copy, so a caller changing it leaves the manifest alone', () => {
        const manifest = { code: { ...code } };
        const answer = liveFileFor(manifest, 'game-a');
        answer.sha256 = 'b'.repeat(64);
        expect(manifest.code.sha256).toBe(code.sha256);
    });
});
