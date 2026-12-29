import { describe, expect, it } from 'vitest';
import { seenOfHash } from './useGamePlace.js';

describe('SETTINGS-682: where the address is, among the Games pages', () => {
    it.each([
        ['#settings/games', false],
        ['#settings/games/ys', false],
        ['#settings/games/system/n64', false],
        ['#settings/permissions/ys', true],
        ['#settings/spoilers', true],
        ['', true],
    ])('%s: away from Games is %s', (hash, away) => {
        expect(seenOfHash(hash).away).toBe(away);
    });
});
