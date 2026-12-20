import { describe, expect, it } from 'vitest';
import { makeActorPictureSrc } from './notes/actorNotes.js';

describe("QUEST-11: an actor's picture URL", () => {
    const built = new Set(['bat-art']);
    it.each([
        ['a built picture', 'g', 'bat-art', '/local-assets/g/actors/bat-art.webp'],
        ['one not built yet', 'g', 'zombie-art', null],
        ['a note naming none', 'g', undefined, null],
        ['no game', null, 'bat-art', null],
    ])('%s', (_what, gameId, picture, want) => {
        expect(makeActorPictureSrc(gameId, built, 'webp', undefined)(picture)).toBe(want);
    });

    it("takes the game's image format", () => {
        expect(makeActorPictureSrc('g', built, 'png', undefined)('bat-art')).toBe(
            '/local-assets/g/actors/bat-art.png',
        );
    });

    it("carries the build's rev, so a rebuilt picture isn't the cached one", () => {
        expect(makeActorPictureSrc('g', built, 'webp', 'abc1')('bat-art')).toBe(
            '/local-assets/g/actors/bat-art.webp?r=abc1',
        );
    });
});
