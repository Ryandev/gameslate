import { describe, expect, it } from 'vitest';
import { currentOs, osFor, startOs } from './current.js';
import { OsUnsupportedError, processesOf, type OsProcesses } from './os.js';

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
});

describe('processesOf', () => {
    it('OSPROC-01: gives each OS its process view', () => {
        for (const platform of ['linux', 'win32'] as const) {
            const os = osFor(platform);
            expect(processesOf(os)).toBe(os.processes);
        }
    });
});

/* Every operation of the interface is answered or refused by name: a new one is a type error
 * here until it is classified, and a classified one must do what it says. */
const WINDOWS: Record<keyof OsProcesses, 'answers' | 'unsupported'> = {
    list: 'answers',
    listPids: 'answers',
    parentPid: 'answers',
    isRunning: 'answers',
    openProcessMemory: 'answers',
    ownerUid: 'unsupported',
    exePath: 'unsupported',
    commandLine: 'unsupported',
    workingDirectory: 'unsupported',
    environment: 'unsupported',
    stat: 'unsupported',
    executableBuildId: 'unsupported',
    mappedPeExecutables: 'unsupported',
    memoryFile: 'unsupported',
    openMemory: 'unsupported',
    udpSocketTables: 'unsupported',
};
const LINUX: Record<keyof OsProcesses, 'answers' | 'unsupported'> = {
    ...Object.fromEntries(Object.keys(WINDOWS).map(k => [k, 'answers'])),
    openProcessMemory: 'unsupported',
} as Record<keyof OsProcesses, 'answers' | 'unsupported'>;

describe('what an OS cannot do', () => {
    it.each([
        ['linux', LINUX],
        ['win32', WINDOWS],
    ] as const)('OSPROC-05: %s classifies every operation of the interface', (platform, table) => {
        expect(Object.keys(osFor(platform).processes).sort()).toEqual(Object.keys(table).sort());
    });

    it.each(
        (Object.keys(WINDOWS) as Array<keyof OsProcesses>)
            .filter(k => WINDOWS[k] === 'unsupported')
            .map(k => [k] as const),
    )('OSPROC-05: Windows refuses %s by name', operation => {
        const { processes } = osFor('win32');
        const ask: unknown = Reflect.get(processes, operation);
        if (typeof ask !== 'function') throw new Error(`${operation} isn't a function`);
        expect(() => void Reflect.apply(ask, processes, [1])).toThrow(OsUnsupportedError);
    });

    it('OSPROC-05: Linux refuses only openProcessMemory', () => {
        expect(
            Object.keys(LINUX).filter(k => LINUX[k as keyof OsProcesses] === 'unsupported'),
        ).toEqual(['openProcessMemory']);
        expect(() => osFor('linux').processes.openProcessMemory(1)).toThrow(OsUnsupportedError);
    });
});
