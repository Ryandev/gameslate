import { describe, expect, it } from 'vitest';
import {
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
        /* a plugin's page is an address now (SETTINGS-313): a deeper path is still none */
        '#settings/plugins/extra/more/deep',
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
