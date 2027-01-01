import { describe, expect, it } from 'vitest';
import { CHECK_EVERY_MS, checkDue } from './check-due.js';

const NOW = Date.parse('2027-01-01T12:00:00Z');

describe('the once-a-day rule of the plugin update check (PLUGINS-107)', () => {
    it.each([
        ['never checked', null, true],
        ['exactly a day ago', NOW - CHECK_EVERY_MS, true],
        ['over a day ago', NOW - CHECK_EVERY_MS - 1, true],
        ['a moment under a day ago', NOW - CHECK_EVERY_MS + 1, false],
        ['just now', NOW, false],
        ['a time ahead of the clock (a wrong clock must not silence the check)', NOW + 1, true],
    ])('PLUGINS-107: %s', (_name, lastCheckAt, due) => {
        expect(checkDue(lastCheckAt, NOW)).toBe(due);
    });

    it('PLUGINS-107: a day is 24 hours', () => {
        expect(CHECK_EVERY_MS).toBe(24 * 60 * 60 * 1000);
    });
});
