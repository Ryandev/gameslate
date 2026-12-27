import { describe, expect, it } from 'vitest';
import { MONO_OK, pickedMissed } from '../tools/ui-check-specs.mjs';

describe('what the demo allows in monospace (THEME-06)', () => {
    it.each([
        ['a version', '0.5.9', true],
        ['a path', '~/.local/share/gameslate', true],
        ['a path with a space and a quote', "~/ROMs/ps3/Demon's Souls/PS3_GAME/USRDIR", true],
        ['an address', '192.168.1.250:4310', true],
        ['a count', '12', false],
        ['a share of a count', '3 / 5', false],
        ['words', "Demon's Souls", false],
    ])('%s', (_, text, allowed) => {
        expect(MONO_OK.test(text)).toBe(allowed);
    });
});

describe('what the demo asks of a picked button (THEME-04, SETTINGS-171)', () => {
    const picked = { name: 'Map', cog: false, ownRed: false, accent: true, green: false };

    it('passes a picked button in the accent', () => {
        expect(pickedMissed(picked)).toBeNull();
    });

    it('fails a picked button without the accent, or in green', () => {
        expect(pickedMissed({ ...picked, accent: false })).toMatch(/"Map" is picked without/);
        expect(pickedMissed({ ...picked, green: true })).toMatch(/\(green\)/);
    });

    it("skips the accent for the open Settings cog, which must be in Settings' own red", () => {
        const cog = { ...picked, name: 'Settings', cog: true, accent: false, ownRed: true };
        expect(pickedMissed(cog)).toBeNull();
        expect(pickedMissed({ ...cog, ownRed: false })).toMatch(/not in Settings' own red/);
    });

    it('does not let another button off for being red', () => {
        expect(pickedMissed({ ...picked, accent: false, ownRed: true })).not.toBeNull();
    });
});
