import { describe, expect, it } from 'vitest';
import type { MappedPeExecutable } from '@gameslate/sources';
import { OsUnsupportedError } from '@gameslate/sources';
import type { Platform } from '@gameslate/sources';
import { consoleGameIds, runningBuildIds, runningBuildIdsWhen, type ScanOs } from './offer-scan.js';

/* the parts the scan reads of a mapped program */
const mapped = (exePath: string, buildId: string): MappedPeExecutable =>
    ({ exePath, pe: { buildId } }) as MappedPeExecutable;

const os = (over: Partial<ScanOs> = {}): ScanOs => ({
    pids: () => [10, 11],
    exePath: pid => `/games/prog${pid}`,
    isGameSlate: () => false,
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
                    if (pid === 11) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
                    return `build-${pid}`;
                },
            }),
        );
        expect(looked).toEqual([11, 12]);
        expect([...ids]).toEqual(['build-12']);
    });

    it("SETTINGS-123: GameSlate's own processes are not looked at, and a refused program's memory map is never read", () => {
        const mapsRead: number[] = [];
        const ids = runningBuildIds(
            os({
                pids: () => [10, 11, 12],
                exePath: pid => (pid === 12 ? '/usr/bin/firefox' : `/games/prog${pid}`),
                isGameSlate: pid => pid === 10,
                mappedPe: pid => {
                    mapsRead.push(pid);
                    return [];
                },
            }),
        );
        expect([...ids]).toEqual(['build-11']);
        expect(mapsRead).toEqual([11]);
    });

    it('SETTINGS-123: a failure that is not an exited or foreign process is not hidden as one', () => {
        const unsupported = () => {
            throw new OsUnsupportedError('windows', 'exePath', 'it needs the process opened');
        };
        expect(() => runningBuildIds(os({ exePath: unsupported }))).toThrow(OsUnsupportedError);
        const gone = Object.assign(new Error('no such process'), { code: 'ESRCH' });
        expect([
            ...runningBuildIds(
                os({
                    exePath: pid => {
                        if (pid === 10) throw gone;
                        return '/games/prog11';
                    },
                }),
            ),
        ]).toEqual(['build-11']);
    });

    it('SETTINGS-101: a scan switched off (direct attach off, or no /proc) looks at no program', () => {
        const made: string[] = [];
        const make = () => {
            made.push('scan');
            return os();
        };
        expect([...runningBuildIdsWhen(false, make)]).toEqual([]);
        expect(made).toEqual([]);
        expect([...runningBuildIdsWhen(true, make)].sort()).toEqual(['build-10', 'build-11']);
    });

    it("a console that fails to identify does not hide the other consoles' games", () => {
        const failing = {
            identify: () => {
                throw new Error('unreadable');
            },
        } as unknown as Platform;
        const working = { identify: () => ({ buildId: 'SLUS-00001' }) } as unknown as Platform;
        expect(consoleGameIds([failing, working], [], 1)).toEqual(['SLUS-00001']);
    });
});
