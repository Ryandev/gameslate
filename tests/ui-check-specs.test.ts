import { describe, expect, it } from 'vitest';
import { MONO_OK } from '../tools/ui-check-specs.mjs';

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
