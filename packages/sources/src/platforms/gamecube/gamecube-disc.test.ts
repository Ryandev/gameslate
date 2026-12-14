import { describe, expect, it } from 'vitest';
import { GAMECUBE_BUILD_ID, gameCubeBuildId, readGameCubeDisc } from './gamecube-disc.js';
import { fakeGameCubeDisc } from './testing/gamecube-fakes.js';

describe('readGameCubeDisc', () => {
    it('SETTINGS-57: reads the game id, disc number and revision from the header', () => {
        const disc = readGameCubeDisc(fakeGameCubeDisc('TEST01', 2, 1));
        expect(disc).toEqual({ gameId: 'TEST01', discNumber: 1, revision: 2 });
        expect(gameCubeBuildId({ gameId: 'TEST01', discNumber: 0, revision: 2 })).toBe('TEST01.02');
    });

    it('SETTINGS-57: gives each disc of a game on two its own build id, as each is pinned by its own sha1', () => {
        const second = gameCubeBuildId({ gameId: 'TEST01', discNumber: 1, revision: 2 });
        expect(second).toBe('TEST01.02.d2');
        expect(GAMECUBE_BUILD_ID.test(second)).toBe(true);
    });

    it.each([
        [
            'a Wii disc (its magic word is at 0x18, not 0x1c)',
            fakeGameCubeDisc('TEST01', 0, 0, { magic: 0, wiiMagic: 0x5d1c9ea3 }),
        ],
        ['a header cut short', fakeGameCubeDisc('TEST01', 0, 0, { bytes: 0x1f })],
        ['zeros', new Uint8Array(0x440)],
    ])("isn't a GameCube disc: %s", (_, head) => {
        expect(readGameCubeDisc(head)).toBeNull();
    });

    it('says a GameCube disc whose game id is not one, rather than take it for no disc', () => {
        expect(() => readGameCubeDisc(fakeGameCubeDisc('te\nst1'))).toThrow(
            /game id isn't six letters and digits \("te\\nst1"\)/,
        );
    });

    it('writes revisions past 99 whole, as its build ids are matched', () => {
        const id = gameCubeBuildId({ gameId: 'TEST01', discNumber: 0, revision: 255 });
        expect(id).toBe('TEST01.255');
        expect(GAMECUBE_BUILD_ID.test(id)).toBe(true);
        expect(GAMECUBE_BUILD_ID.test('TEST01.2')).toBe(false);
    });
});
