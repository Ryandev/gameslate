import { describe, expect, it } from 'vitest';
import { worksWithLine } from './game-where.js';

/* SETTINGS-833: the words, in one place, with the real strings */
describe('SETTINGS-833: the line that says where a game works', () => {
    it.each([
        [['linux'], 'Works with: the Linux version.'],
        [['proton'], 'Works with: the Windows version on Linux, through Proton.'],
        [
            ['linux', 'proton'],
            'Works with: the Linux version; the Windows version on Linux, through Proton.',
        ],
        [
            ['proton', 'windows'],
            'Works with: the Windows version on Linux, through Proton; the Windows version on Windows.',
        ],
        [['windows'], 'Works with: the Windows version on Windows.'],
        [
            ['linux', 'proton', 'windows'],
            'Works with: the Linux version; the Windows version on Linux, through Proton; the Windows version on Windows.',
        ],
    ] as const)('%j', (where, line) => {
        expect(worksWithLine(where)).toBe(line);
    });
    it('says nothing for a game with no fact (an emulated or disc game) or an empty one', () => {
        expect(worksWithLine(undefined)).toBeNull();
        expect(worksWithLine([])).toBeNull();
    });
});
