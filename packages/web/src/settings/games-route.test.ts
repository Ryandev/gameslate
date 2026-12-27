import { describe, expect, it } from 'vitest';
import { hashOfGamePlace } from './game-hash.js';
import { gamePlaceFromHash, isCanonicalHash, placeFromHash } from './settings-route.js';

describe('SETTINGS-370, 374: Games addresses', () => {
    it('SETTINGS-370: Games is a page with its own address', () => {
        expect(placeFromHash('#settings/games')).toBe('games');
        expect(hashOfGamePlace(null)).toBe('#settings/games');
    });

    it('SETTINGS-374: a game has an address that reads back, under Games', () => {
        expect(hashOfGamePlace('doom-1')).toBe('#settings/games/doom-1');
        expect(gamePlaceFromHash('#settings/games/doom-1')).toBe('doom-1');
        expect(placeFromHash('#settings/games/doom-1')).toBe('games');
        expect(isCanonicalHash('#settings/games/doom-1', 'games')).toBe(true);
        expect(isCanonicalHash('#settings/games/doom-1', 'plugins')).toBe(false);
    });

    it.each([
        '#settings/games',
        '#settings/games/',
        '#settings/games/..',
        '#settings/games/a/b',
        '#settings/games/<img src=x>',
        '#settings/games/a%2Fb',
        '#settings/plugins/doom',
    ])('SETTINGS-374: %j names no game, never a path or markup', hash => {
        expect(gamePlaceFromHash(hash)).toBeNull();
    });
});
