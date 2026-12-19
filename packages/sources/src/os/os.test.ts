import { describe, expect, it } from 'vitest';
import { currentOs, osFor } from './current.js';
import { processesOf } from './os.js';

describe('osFor', () => {
    it.each([
        ['linux', 'linux'],
        ['win32', 'windows'],
    ] as const)('maps %s to %s', (platform, id) => {
        expect(osFor(platform).id).toBe(id);
    });

    it.each(['darwin', 'freebsd', 'aix'] as const)('refuses %s by name', platform => {
        expect(() => osFor(platform)).toThrow(
            new RegExp(`Linux and Windows only, not ${platform}`),
        );
    });

    it.runIf(process.platform === 'linux' || process.platform === 'win32')(
        "picks this process's OS once",
        () => {
            expect(currentOs()).toBe(currentOs());
        },
    );
});

describe('processesOf', () => {
    it('gives Linux its process table', () => {
        expect(processesOf(osFor('linux')).isRunning(process.pid)).toBe(
            process.platform === 'linux',
        );
    });

    it('refuses an OS with none, naming it', () => {
        expect(() => processesOf(osFor('win32'))).toThrow(/windows has no way to inspect/);
    });
});
