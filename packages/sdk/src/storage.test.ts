import { describe, expect, it } from 'vitest';
import { MAX_STORAGE_GAMES } from './storage.js';
import { StorageResponseSchema } from './storage-schema.js';

describe('StorageResponseSchema', () => {
    it('SETTINGS-413: an answer lists a bounded number of games', () => {
        const games = (n: number) =>
            Array.from({ length: n }, (_, i) => ({ gameId: `g${i}`, bytes: 1 }));
        expect(
            StorageResponseSchema.safeParse({ totalBytes: 1, maps: games(MAX_STORAGE_GAMES) })
                .success,
        ).toBe(true);
        expect(
            StorageResponseSchema.safeParse({ totalBytes: 1, maps: games(MAX_STORAGE_GAMES + 1) })
                .success,
        ).toBe(false);
    });
});
