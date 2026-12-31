import { describe, expect, it } from 'vitest';
import { USAGE, helpFor, usageFor } from './usage.js';

/* every subcommand runDrive's switch takes */
const COMMANDS = [
    'freeze',
    'thaw',
    'frame',
    'peek',
    'ram',
    'press',
    'tas',
    'attract',
    'ra',
    'find',
    'codes',
    'm64',
    'sha1',
    'disc-check',
    'headless',
];

describe('drive --help', () => {
    it.each(COMMANDS)('has a usage section for %s, starting "usage: mabel drive"', command => {
        const text = usageFor(command) ?? '';
        expect(text).toMatch(/^usage: mabel drive /);
        expect(text.split('\n')[0]).toMatch(new RegExp(`(drive |\\| )${command}\\b`));
    });

    it("gives a subcommand only its own sections (tas's two, not attract's)", () => {
        const tas = usageFor('tas') ?? '';
        expect(tas).toContain('--retroarch <exe> --core <.so>');
        expect(tas).toContain('--emulator bizhawk');
        expect(tas).not.toMatch(/drive (attract|find|m64)/);
        expect(usageFor('jump')).toBeUndefined();
    });

    it.each([
        [['--help'], USAGE],
        [['-h'], USAGE],
        [['tas', '--help'], usageFor('tas')],
        [['tas', 'm.bk2', '-h'], usageFor('tas')],
        [['freeze', '--help'], usageFor('freeze')],
        [['press', '--pid', '12', '--help'], usageFor('press')],
    ])('answers %j with help', (args, text) => {
        expect(text).toBeDefined();
        expect(helpFor(args)).toBe(text);
    });

    it.each([[[]], [['tas', 'm.bk2', 'rom.z64', '7500']], [['jump', '--help']]])(
        'asks for no help with %j',
        args => {
            expect(helpFor(args)).toBeUndefined();
        },
    );
});
