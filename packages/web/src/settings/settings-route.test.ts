import { describe, expect, it } from 'vitest';
import { hashOfPermissionGame } from './permissions-state.js';
import {
    hashOfHelpQuestion,
    hashOfPlace,
    helpQuestionFromHash,
    hashOfShareStep,
    hashOfUrl,
    isCanonicalHash,
    isSettingsHash,
    permissionGameFromHash,
    placeFromHash,
    SETTINGS_PAGES,
    settingsChangeOf,
    shareStepFromHash,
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

    it('SETTINGS-158, SETTINGS-846, PAIRING-141: a page under Share has its own address, kept as it is, and any other is the list', () => {
        for (const step of ['add', 'help'] as const) {
            const hash = hashOfShareStep(step);
            expect(hash).toBe(`#settings/share/${step}`);
            expect(shareStepFromHash(hash)).toBe(step);
            expect(placeFromHash(hash)).toBe('share');
            expect(isCanonicalHash(hash, 'share')).toBe(true);
            expect(isCanonicalHash(hash, 'help')).toBe(false);
        }
        expect(hashOfShareStep(null)).toBe(hashOfPlace('share'));
        for (const hash of ['#settings/share', '#settings/share/', '#settings/share/add/x'])
            expect(shareStepFromHash(hash)).toBeNull();
        expect(placeFromHash('#settings/share/<img src=x>')).toBeNull();
    });

    it('SETTINGS-158, SETTINGS-901: the two questions the card leads to have an address each under Help, and any other is the list', () => {
        for (const id of ['set-up', 'no-show'] as const) {
            const hash = hashOfHelpQuestion(id);
            expect(hash).toBe(`#settings/help/${id}`);
            expect(helpQuestionFromHash(hash)).toBe(id);
            expect(placeFromHash(hash)).toBe('help');
            expect(isCanonicalHash(hash, 'help')).toBe(true);
            expect(isCanonicalHash(hash, 'share')).toBe(false);
        }
        for (const other of ['#settings/help', '#settings/help/', '#settings/help/set-up/x'])
            expect(helpQuestionFromHash(other)).toBeNull();
        expect(placeFromHash('#settings/help/<img src=x>')).toBeNull();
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

describe('SETTINGS-392: a game has its own address under Permissions', () => {
    it('reads #settings/permissions/<id>, and writes the same back', () => {
        expect(permissionGameFromHash('#settings/permissions/oot')).toBe('oot');
        expect(hashOfPermissionGame('oot')).toBe('#settings/permissions/oot');
        expect(hashOfPermissionGame(null)).toBe('#settings/permissions');
        expect(placeFromHash('#settings/permissions/oot')).toBe('permissions');
        expect(placeFromHash('#settings/permissions')).toBe('permissions');
        expect(isCanonicalHash('#settings/permissions/oot', 'permissions')).toBe(true);
    });

    it('reads no id that is a path, markup or deeper', () => {
        for (const hash of [
            '#settings/permissions/',
            '#settings/permissions/..',
            '#settings/permissions/a/b',
            '#settings/permissions/<img src=x>',
            '#settings/permissions/%2e%2e',
            '#settings/plugins/oot',
        ]) {
            expect(permissionGameFromHash(hash), hash).toBeNull();
        }
        expect(placeFromHash('#settings/permissions/<x>')).toBeNull();
        expect(isCanonicalHash('#settings/permissions/<x>', null)).toBe(false);
    });
});
