import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fuzzParameters } from '../../testing/fuzz-settings.js';
import { GAMECUBE_BUILD_ID, gameCubeBuildId, readGameCubeDisc } from './gamecube-disc.js';

/*
 * Property tests of the GameCube header reader: the first bytes of an image the player picked.
 * For any bytes it returns null, or a disc whose build id has the shape a pack pins, or throws an
 * Error; it reads only the header it was given (it has no read callback to ask for more). Run
 * counts and the seed come from the environment (`testing/fuzz-settings.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

const MAGIC = [0xc2, 0x33, 0x9f, 0x3d];
const MAGIC_OFFSET = 0x1c;

/* the header in a larger buffer, at an offset, as a file read may hand it over */
const viewAt = (bytes: Uint8Array, offset: number): Uint8Array => {
    const big = new Uint8Array(offset + bytes.length + 5).fill(0xa5);
    big.set(bytes, offset);
    return big.subarray(offset, offset + bytes.length);
};

const withMagic = fc
    .tuple(fc.uint8Array({ minLength: 0x20, maxLength: 0x60 }), fc.nat({ max: 7 }))
    .map(([head, offset]) => {
        head.set(MAGIC, MAGIC_OFFSET);
        return viewAt(head, offset);
    });
const gameId = fc.stringMatching(/^[A-Z0-9]{6}$/);
const wellFormed = fc
    .tuple(gameId, fc.uint8Array({ minLength: 0x20, maxLength: 0x20 }), fc.nat({ max: 7 }))
    .map(([id, head, offset]) => {
        head.set(MAGIC, MAGIC_OFFSET);
        head.set(
            Uint8Array.from(id, c => c.charCodeAt(0)),
            0,
        );
        return viewAt(head, offset);
    });

function readOrNull(head: Uint8Array) {
    try {
        return readGameCubeDisc(head);
    } catch (error) {
        /* Recovered: a header with the magic word and no game id is refused with an Error, which
         * the property allows; anything else fails the test. */
        if (!(error instanceof Error)) throw error;
        return null;
    }
}

describe('readGameCubeDisc properties', () => {
    it(
        'returns null, throws an Error, or names a disc with a pinnable build id',
        () => {
            fc.assert(
                fc.property(
                    fc.oneof(fc.uint8Array({ maxLength: 0x80 }), withMagic, wellFormed),
                    head => {
                        const disc = readOrNull(head);
                        const ids = disc === null ? [] : [gameCubeBuildId(disc)];
                        for (const id of ids) expect(id).toMatch(GAMECUBE_BUILD_ID);
                    },
                ),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'reads a well-formed header to the id, disc number and revision it holds',
        () => {
            fc.assert(
                fc.property(wellFormed, head => {
                    const disc = readGameCubeDisc(head);
                    expect(disc).not.toBeNull();
                    expect(disc?.gameId).toBe(String.fromCharCode(...head.subarray(0, 6)));
                    expect(disc?.discNumber).toBe(head[6]);
                    expect(disc?.revision).toBe(head[7]);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'is null for a header too short to hold the magic word',
        () => {
            fc.assert(
                fc.property(fc.uint8Array({ maxLength: 0x1f }), head => {
                    expect(readGameCubeDisc(head)).toBeNull();
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );
});
