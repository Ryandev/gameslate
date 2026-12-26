import { describe, expect, it } from 'vitest';
import { hashOfPlace, isSettingsHash, placeFromHash, SETTINGS_PAGES } from './settings-route.js';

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
