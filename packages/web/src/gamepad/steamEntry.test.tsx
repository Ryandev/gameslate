import { afterEach, describe, expect, it } from 'vitest';
import { isSteamEntry } from './steamEntry.js';

const at = (search: string) => window.history.replaceState(null, '', `/${search}`);
afterEach(() => at(''));

describe('the Steam entry (STEAMENTRY-03)', () => {
    it('STEAMENTRY-03: an address with ?steam is the entry, any other is not', () => {
        at('');
        expect(isSteamEntry()).toBe(false);
        at('?steam');
        expect(isSteamEntry()).toBe(true);
        at('?a=1&steam=1');
        expect(isSteamEntry()).toBe(true);
        at('?steamy=1');
        expect(isSteamEntry()).toBe(false);
    });
});
