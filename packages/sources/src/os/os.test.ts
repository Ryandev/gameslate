import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { currentOs, osFor, startOs } from './current.js';
import {
    OsUnsupportedError,
    processesOf,
    type Os,
    type OsProcesses,
    type PcGameAccess,
} from './os.js';
import type { GameOpener } from './windows/windows-game.js';
import type { ProgramOpener } from './windows/windows-program.js';
import { createWindowsOs } from './windows/windows-os.js';
import type { Kernel32 } from './windows/windows-memory.js';

describe('osFor', () => {
    it.each([
        ['linux', 'linux'],
        ['win32', 'windows'],
    ] as const)('OSPROC-01: maps %s to %s', (platform, id) => {
        expect(osFor(platform).id).toBe(id);
    });

    it.each(['darwin', 'freebsd', 'aix'] as const)('OSPROC-01: refuses %s by name', platform => {
        expect(() => osFor(platform)).toThrow(
            new RegExp(`Linux and Windows only, not ${platform}`),
        );
    });

    it.runIf(process.platform === 'linux' || process.platform === 'win32')(
        "picks this process's OS once, and says so when asked to start it again",
        () => {
            const os = startOs({ koffiPath: 'koffi.node' });
            expect(currentOs()).toBe(os);
            expect(() => startOs({ koffiPath: 'koffi.node' })).toThrow(/already picked/);
        },
    );

    it.runIf(process.platform === 'linux' || process.platform === 'win32')(
        'asking for the OS before starting it picks one, and starting it then is refused',
        async () => {
            vi.resetModules();
            const fresh = await import('./current.js');
            const picked = fresh.currentOs();
            expect(fresh.currentOs()).toBe(picked);
            expect(() => fresh.startOs({ koffiPath: 'koffi.node' })).toThrow(
                /startOs comes before/,
            );
        },
    );
});

describe('startGivenOs', () => {
    it('OSPROC-14: uses the OS it is given, whatever the platform maps to', async () => {
        vi.resetModules();
        const fresh = await import('./current.js');
        const given = { ...fresh.osFor('linux'), refusalText: () => 'given' };
        expect(fresh.startGivenOs(given)).toBe(given);
        expect(fresh.currentOs()).toBe(given);
    });

    it('OSPROC-14: is picked once, and startOs after it is refused', async () => {
        vi.resetModules();
        const fresh = await import('./current.js');
        const given = fresh.osFor('linux');
        fresh.startGivenOs(given);
        expect(() => fresh.startGivenOs(given)).toThrow(/already picked/);
        expect(() => fresh.startOs({ koffiPath: 'koffi.node' })).toThrow(/already picked/);
    });

    it.runIf(process.platform === 'linux' || process.platform === 'win32')(
        'OSPROC-14: comes before currentOs: after it picked one, startGivenOs is refused',
        async () => {
            vi.resetModules();
            const fresh = await import('./current.js');
            const picked = fresh.currentOs();
            expect(() => fresh.startGivenOs(picked)).toThrow(/startGivenOs comes before/);
        },
    );
});

const onLinux = process.platform === 'linux';

describe('processesOf', () => {
    it.runIf(onLinux)('OSPROC-01: Linux answers about this very process', () => {
        const { processes } = osFor('linux');
        expect(processes.isRunning(process.pid)).toBe(true);
        expect(processes.parentPid(process.pid)).toBe(process.ppid);
    });

    it('OSPROC-01: Windows answers from its table', () => {
        const os = createWindowsOs(() => fakeK32([{ pid: 7, parentPid: 1, exeName: 'a.exe' }]));
        expect(os.processes.isRunning(7)).toBe(true);
        expect(os.processes.isRunning(8)).toBe(false);
    });

    it('OSPROC-01: gives each OS its process view', () => {
        for (const platform of ['linux', 'win32'] as const) {
            const os = osFor(platform);
            expect(processesOf(os)).toBe(os.processes);
        }
    });
});

/* kernel32 over a small table */
function fakeK32(table: Array<{ pid: number; parentPid: number; exeName: string }>): Kernel32 {
    return {
        listProcesses: () => table,
        openProcess: () => 1n,
        queryRegion: () => null,
        readMemory: () => 0,
        exitCode: () => 259,
        closeHandle: () => {},
        imagePath: () => {
            throw new Error('this test does not ask for a program path');
        },
        startTime: () => {
            throw new Error('this test does not ask for a start time');
        },
        lastError: () => 0,
    };
}

/* Every operation of the interface is answered or refused by name, each OS's table written out: a
 * new one is a type error here until it is classified, and a classified one must do what it says. */
type Table = Record<keyof OsProcesses, 'answers' | 'unsupported'>;
const WINDOWS: Table = {
    list: 'answers',
    listPids: 'answers',
    parentPid: 'answers',
    isRunning: 'answers',
    emulators: 'answers',
    openMemory: 'answers',
    ownerUid: 'unsupported',
    exePath: 'unsupported',
    commandLine: 'unsupported',
    workingDirectory: 'unsupported',
    environment: 'unsupported',
    stat: 'unsupported',
    executableBuildId: 'unsupported',
    mappedPeExecutables: 'unsupported',
    memoryFile: 'unsupported',
    udpSocketTables: 'unsupported',
};
const LINUX: Table = {
    list: 'answers',
    listPids: 'answers',
    parentPid: 'answers',
    isRunning: 'answers',
    emulators: 'unsupported',
    ownerUid: 'answers',
    exePath: 'answers',
    commandLine: 'answers',
    workingDirectory: 'answers',
    environment: 'answers',
    stat: 'answers',
    executableBuildId: 'answers',
    mappedPeExecutables: 'answers',
    memoryFile: 'answers',
    openMemory: 'answers',
    udpSocketTables: 'answers',
};

const operations = (table: Table, kind: 'answers' | 'unsupported') =>
    (Object.keys(table) as Array<keyof OsProcesses>).filter(k => table[k] === kind);

/* the operation, called with this process's id */
function call(processes: OsProcesses, operation: keyof OsProcesses, pid: number): unknown {
    const fn: unknown = Reflect.get(processes, operation);
    if (typeof fn !== 'function') throw new Error(`${operation} isn't a function`);
    return Reflect.apply(fn, processes, [pid]);
}

describe('what an OS cannot do', () => {
    it.each([
        ['linux', LINUX],
        ['win32', WINDOWS],
    ] as const)('OSPROC-05: %s classifies every operation of the interface', (platform, table) => {
        expect(Object.keys(osFor(platform).processes).sort()).toEqual(Object.keys(table).sort());
    });

    it.each([
        ['linux', LINUX],
        ['win32', WINDOWS],
    ] as const)('OSPROC-05: %s refuses each unsupported operation by name', (platform, table) => {
        for (const operation of operations(table, 'unsupported')) {
            expect(() => call(osFor(platform).processes, operation, 1), operation).toThrow(
                OsUnsupportedError,
            );
        }
    });

    it('OSPROC-05: Windows answers each operation it says it does, with this process listed', () => {
        const os = createWindowsOs(
            () => fakeK32([{ pid: 4242, parentPid: 1, exeName: 'retroarch.exe' }]),
            9999,
        );
        for (const operation of operations(WINDOWS, 'answers')) {
            expect(() => call(os.processes, operation, 4242), operation).not.toThrow(
                OsUnsupportedError,
            );
        }
    });

    it.runIf(onLinux)(
        'OSPROC-05: Linux answers each operation it says it does, for this process',
        () => {
            const { processes } = osFor('linux');
            for (const operation of operations(LINUX, 'answers')) {
                let error: unknown = null;
                try {
                    call(processes, operation, process.pid);
                } catch (e) {
                    error = e;
                }
                expect(error instanceof OsUnsupportedError, operation).toBe(false);
            }
        },
    );
});

describe('the Os contract for reading a PC game (WINGAME-05, 07)', () => {
    it('WINGAME-05: the contract is the two openers on Windows, and none on Linux', () => {
        /* the types: the two narrow openers, Windows only */
        expectTypeOf<PcGameAccess>().toEqualTypeOf<{
            programs: ProgramOpener;
            games: GameOpener;
        }>();
        expectTypeOf<Os['games']>().toEqualTypeOf<PcGameAccess | undefined>();
        const windows = createWindowsOs(() => fakeK32([]), 9999);
        expect(Object.keys(windows.games ?? {}).sort()).toEqual(['games', 'programs']);
        expect(typeof windows.games?.programs).toBe('function');
        expect(typeof windows.games?.games).toBe('function');
        expect(osFor('linux').games).toBeUndefined();
    });
});
