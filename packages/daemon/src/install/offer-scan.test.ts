import { describe, expect, it } from 'vitest';
import type { MappedPeExecutable } from '@gameslate/sources';
import { runningBuildIds, type ScanOs } from './offer-scan.js';

/* the parts the scan reads of a mapped program */
const mapped = (exePath: string, buildId: string): MappedPeExecutable =>
    ({ exePath, pe: { buildId } }) as MappedPeExecutable;

const os = (over: Partial<ScanOs> = {}): ScanOs => ({
    pids: () => [10, 11],
    exePath: pid => `/games/prog${pid}`,
    buildId: pid => `build-${pid}`,
    mappedPe: () => [],
    consoleIds: () => [],
    ...over,
});

describe('runningBuildIds', () => {
    it('SETTINGS-123: gathers a program, its mapped Windows programs and an emulator game', () => {
        const ids = runningBuildIds(
            os({
                mappedPe: pid => (pid === 10 ? [mapped('C:\\g\\game.exe', 'pe-1')] : []),
                consoleIds: pid => (pid === 11 ? ['SLUS-00001'] : []),
            }),
        );
        expect([...ids].sort()).toEqual(['SLUS-00001', 'build-10', 'build-11', 'pe-1']);
    });

    it('SETTINGS-123: a never-readable program is not looked at, and one that vanished does not stop the scan', () => {
        const looked: number[] = [];
        const ids = runningBuildIds(
            os({
                pids: () => [10, 11, 12],
                exePath: pid => (pid === 10 ? '/usr/bin/firefox' : `/games/prog${pid}`),
                buildId: pid => {
                    looked.push(pid);
                    if (pid === 11) throw new Error('gone');
                    return `build-${pid}`;
                },
            }),
        );
        expect(looked).toEqual([11, 12]);
        expect([...ids]).toEqual(['build-12']);
    });
});
