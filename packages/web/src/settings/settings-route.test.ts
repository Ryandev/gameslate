import { describe, expect, it } from 'vitest';
import {
    gameIdFromHash,
    hashOfGame,
    hashOfPlace,
    hashOfUrl,
    isSettingsHash,
    placeFromHash,
    SETTINGS_PAGES,
    settingsChangeOf,
} from './settings-route.js';

describe('Settings addresses', () => {
    it.each(SETTINGS_PAGES.map(id => [id]))(
        'SETTINGS-158: %s has an address that reads back',
        id => {
            expect(placeFromHash(hashOfPlace(id))).toBe(id);
        },
    );

    it('SETTINGS-158: the home list is `#settings`, and no page', () => {
        expect(hashOfPlace(null)).toBe('#settings');
        expect(placeFromHash('#settings')).toBeNull();
    });

    it.each([
        '',
        '#',
        '#settings/',
        '#settings/nope',
        '#settings/plugins/extra',
        '#settings/../etc',
        '#settings/<img src=x onerror=1>',
        '#settings/__proto__',
        '#settings/constructor',
        '#Settings/plugins',
        '#panels=map',
    ])('SETTINGS-158: %j is the home list, never a path or markup', hash => {
        expect(placeFromHash(hash)).toBeNull();
    });

    it('SETTINGS-158: knows its own hashes from a pairing link or an older link', () => {
        expect(isSettingsHash('#settings')).toBe(true);
        expect(isSettingsHash('#settings/about')).toBe(true);
        expect(isSettingsHash('#pair=abc')).toBe(false);
        expect(isSettingsHash('#panels=map')).toBe(false);
    });
});

describe('what a hashchange did to Settings', () => {
    const at = (hash: string) => `https://pc.local:4310/${hash}`;
    const change = (from: string, to: string) =>
        settingsChangeOf({ oldURL: at(from), newURL: at(to) });

    it("SETTINGS-158: a Settings address opens; Settings going to none leaves; the rest is not Settings'", () => {
        expect(change('', '#settings/about')).toBe('opens');
        expect(change('#settings/about', '#settings')).toBe('opens');
        expect(change('#settings/about', '')).toBe('leaves');
        /* a pairing link opened over Settings: no Settings address goes to none */
        expect(change('#settings/about', '#pair=abc')).toBe('other');
        expect(change('', '#pair=abc')).toBe('other');
        expect(change('#pair=abc', '')).toBe('other');
        expect(hashOfUrl(at(''))).toBe('');
        expect(hashOfUrl(at('#a=b'))).toBe('#a=b');
    });
});

describe('the address of a game (SETTINGS-220)', () => {
    it('SETTINGS-220: Games is a page of the closed list, and a game opens under it', () => {
        expect(SETTINGS_PAGES).toContain('games');
        expect(hashOfPlace('games')).toBe('#settings/games');
        expect(placeFromHash('#settings/games/yoshis-story')).toBe('games');
        expect(isSettingsHash('#settings/games/yoshis-story')).toBe(true);
    });

    it('SETTINGS-220: a game id reads back from its address, whatever characters it has', () => {
        for (const id of ['yoshis-story', 'a b', 'x/y', 'é&=#?']) {
            expect(gameIdFromHash(hashOfGame(id))).toBe(id);
        }
        expect(hashOfGame('x/y')).toBe('#settings/games/x%2Fy');
    });

    it.each([
        '',
        '#settings',
        '#settings/games',
        '#settings/games/',
        '#settings/plugins/yoshis-story',
        '#settings/games/%E0%A4%A',
        '#settings/games/' + 'a'.repeat(300),
    ])('SETTINGS-220: %j names no game', hash => {
        expect(gameIdFromHash(hash)).toBeNull();
    });
});
