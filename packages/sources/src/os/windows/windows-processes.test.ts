import { describe, expect, it, vi } from 'vitest';
import {
    childrenOf,
    findProcesses,
    OsUnsupportedError,
    type OsProcesses,
    type ProcessEntry,
} from '../os.js';
import { osFor } from '../current.js';
import { createWindowsOs } from './windows-os.js';
import { ERROR_INVALID_PARAMETER, type Kernel32 } from './windows-memory.js';

/* a Windows with a few processes, and kernel32 calls that are counted */
const TABLE: ProcessEntry[] = [
    { pid: 4, parentPid: 0, exeName: 'System' },
    { pid: 100, parentPid: 4, exeName: 'explorer.exe' },
    { pid: 200, parentPid: 100, exeName: 'retroarch.exe' },
    { pid: 201, parentPid: 200, exeName: 'helper.exe' },
    { pid: 300, parentPid: 100, exeName: 'notepad.exe' },
];

function fakeKernel32(table = TABLE) {
    const calls = { open: [] as number[], list: 0, close: 0 };
    const k32: Kernel32 = {
        listProcesses: () => {
            calls.list++;
            return table;
        },
        openProcess: (_access, pid) => {
            calls.open.push(pid);
            return BigInt(pid);
        },
        queryRegion: () => null,
        readMemory: () => 0,
        exitCode: () => 259,
        closeHandle: () => void calls.close++,
        imagePath: () => {
            throw new Error('this test does not ask for a program path');
        },
        startTime: () => {
            throw new Error('this test does not ask for a start time');
        },
        lastError: () => 5,
    };
    return { k32, calls };
}

const windows = (table = TABLE, ownPid = 999) => {
    const fake = fakeKernel32(table);
    return { ...fake, processes: createWindowsOs(() => fake.k32, ownPid).processes };
};

describe('Windows behind Os.processes', () => {
    it('OSPROC-01: Windows has a process view', () => {
        expect(createWindowsOs(() => fakeKernel32().k32).id).toBe('windows');
        expect(createWindowsOs(() => fakeKernel32().k32).processes).toBeDefined();
    });

    it('OSPROC-02: lists every process with its parent and program, opening none', () => {
        const { processes, calls } = windows();
        expect(processes.list()).toEqual(TABLE);
        expect(processes.listPids()).toEqual([4, 100, 200, 201, 300]);
        expect(calls.open).toEqual([]);
    });

    it('OSPROC-03: finds a program by name, and a process by its children', () => {
        const { processes } = windows();
        expect(
            findProcesses(processes, e => /^retroarch/i.test(e.exeName)).map(e => e.pid),
        ).toEqual([200]);
        expect(childrenOf(processes, 100).map(e => e.pid)).toEqual([200, 300]);
        expect(childrenOf(processes, 300)).toEqual([]);
    });

    it('OSPROC-03: a process that is not there has no parent and is not running', () => {
        const { processes } = windows();
        expect(processes.parentPid(200)).toBe(100);
        expect(processes.parentPid(7777)).toBeNull();
        expect(processes.isRunning(200)).toBe(true);
        expect(processes.isRunning(7777)).toBe(false);
    });

    it('OSPROC-04: opens a known emulator for reading, and no other program', () => {
        const { processes, calls } = windows();
        const opened = processes.openMemory(200);
        expect('refused' in opened).toBe(false);
        expect(calls.open).toEqual([200]);
        /* an ordinary program, a helper of the emulator, a system process */
        for (const pid of [300, 201, 4]) {
            expect(() => processes.openMemory(pid)).toThrow(/isn't an emulator GameSlate reads/);
        }
        expect(calls.open).toEqual([200]);
    });

    it("OSPROC-04: never opens GameSlate's own process, even named like an emulator", () => {
        const { processes, calls } = windows(
            [...TABLE, { pid: 999, parentPid: 100, exeName: 'retroarch.exe' }],
            999,
        );
        expect(() => processes.openMemory(999)).toThrow(/GameSlate's own process/);
        expect(calls.open).toEqual([]);
    });

    it("OSPROC-04: a process that exited since the list is refused with Windows' code, not thrown", () => {
        const { processes, calls } = windows();
        expect(processes.openMemory(5555)).toEqual({
            refused: 'gone',
            code: ERROR_INVALID_PARAMETER,
        });
        expect(calls.open).toEqual([]);
    });

    it.each([
        [5, { refused: 'access-denied', code: 5 }],
        [87, { refused: 'gone', code: 87 }],
        [31, { refused: 'failed', code: 31 }],
    ] as const)("OSPROC-11: Windows' error %i is said as %j", (code, said) => {
        const fake = fakeKernel32();
        fake.k32.openProcess = () => 0n;
        fake.k32.lastError = () => code;
        const { processes } = createWindowsOs(() => fake.k32, 999);
        expect(processes.openMemory(200)).toEqual(said);
    });

    it('OSPROC-04: a Wine PE path is refused by name: it names an image in a Linux process', () => {
        const { processes, calls } = windows();
        expect(() => processes.openMemory(200, '/x/game.exe')).toThrow(OsUnsupportedError);
        expect(calls.open).toEqual([]);
    });

    it('OSPROC-12: the emulators are the known programs by name, never GameSlate itself', () => {
        const { processes } = windows(
            [
                ...TABLE,
                { pid: 400, parentPid: 100, exeName: 'duckstation-qt-x64-ReleaseLTCG.exe' },
                { pid: 999, parentPid: 100, exeName: 'retroarch.exe' },
            ],
            999,
        );
        expect(processes.emulators().map(e => e.pid)).toEqual([200, 400]);
    });

    it.each<[string, (p: OsProcesses) => unknown]>([
        ['ownerUid', p => p.ownerUid(200)],
        ['exePath', p => p.exePath(200)],
        ['commandLine', p => p.commandLine(200)],
        ['workingDirectory', p => p.workingDirectory(200)],
        ['environment', p => p.environment(200)],
        ['stat', p => p.stat(200)],
        ['executableBuildId', p => p.executableBuildId(200)],
        ['mappedPeExecutables', p => p.mappedPeExecutables(200)],
        ['memoryFile', p => p.memoryFile(200)],
        ['udpSocketTables', p => p.udpSocketTables()],
    ])(
        'OSPROC-05: %s is refused by name, never answered with nothing, and opens nothing',
        (operation, ask) => {
            const { processes, calls } = windows();
            let error: unknown;
            try {
                ask(processes);
            } catch (e) {
                error = e;
            }
            expect(error).toBeInstanceOf(OsUnsupportedError);
            expect(error).toMatchObject({ os: 'windows', operation });
            expect(String(error)).toMatch(new RegExp(`windows can't ${operation}: .{10,}`));
            expect(calls.open).toEqual([]);
        },
    );
});

/* an emulator with one readable region at 0x1000..0x3000 and bytes counting up from the address */
function emulatorKernel32() {
    const { k32, calls } = fakeKernel32();
    k32.queryRegion = (_h, at) =>
        at === 0n
            ? {
                  base: 0x1000n,
                  size: 0x2000n,
                  state: 0x1000,
                  protect: 0x04,
                  type: 0x20000,
                  allocationBase: 0x1000n,
              }
            : null;
    k32.lastError = () => ERROR_INVALID_PARAMETER;
    k32.readMemory = (_h, address, target) => {
        target.forEach((_, i) => (target[i] = Number(address + BigInt(i)) & 0xff));
        return target.length;
    };
    let alive = true;
    k32.exitCode = () => (alive ? 259 : 0);
    return { k32, calls, exit: () => (alive = false) };
}

function openedReader(fake = emulatorKernel32()) {
    const { processes } = createWindowsOs(() => fake.k32, 999);
    const reader = processes.openMemory(200);
    if ('refused' in reader) throw new Error('refused');
    return { reader, ...fake };
}

describe('a Windows emulator as the OS-neutral reader', () => {
    it('OSPROC-10: gives its regions, with no shared-mapping identity', () => {
        const { reader } = openedReader();
        expect(reader.readableRegions()).toEqual([{ start: 0x1000n, end: 0x3000n }]);
        expect(reader.sharedReadableRegions()).toEqual([{ start: 0x1000n, end: 0x3000n }]);
        expect(reader.pid).toBe(200);
        expect(reader.buildId).toBeNull();
    });

    it('OSPROC-10: reads bytes as a Buffer, and null when Windows read fewer', () => {
        const { reader, k32 } = openedReader();
        expect(reader.read(0x1002n, 3)).toEqual(Buffer.from([2, 3, 4]));
        k32.readMemory = () => 1;
        expect(reader.read(0x1002n, 3)).toBeNull();
    });

    it('OSPROC-10: knows whether the process runs, and lets go of its handle', () => {
        const { reader, exit, calls } = openedReader();
        expect(reader.running()).toBe(true);
        exit();
        expect(reader.running()).toBe(false);
        reader.close();
        expect(calls.close).toBe(1);
        expect(() => reader.read(0x1000n, 1)).toThrow(/handle is closed/);
    });

    it.each(['isValidRange', 'resolveSymbol', 'findModule', 'imageRegions'] as const)(
        'OSPROC-10: %s is refused by name, never answered with nothing',
        operation => {
            const { reader } = openedReader();
            const ask: unknown = Reflect.get(reader, operation);
            if (typeof ask !== 'function') throw new Error(`${operation} isn't a function`);
            expect(() => void Reflect.apply(ask, reader, [0x1000n, 4])).toThrow(OsUnsupportedError);
        },
    );
});

describe('Windows binds kernel32 on first use', () => {
    it('OSPROC-07: nothing is loaded until a process question is asked, and once only', () => {
        const load = vi.fn(() => fakeKernel32().k32);
        const { processes } = createWindowsOs(load, 999);
        expect(load).not.toHaveBeenCalled();
        processes.list();
        processes.listPids();
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('OSPROC-07: a koffi.node that is not there fails the first question, naming the path given', () => {
        const where = '/home/user/GameSlate/app/koffi.node';
        const { processes } = osFor('win32', { koffiPath: where });
        expect(() => processes.list()).toThrow(/app\/koffi\.node isn't there/);
        expect(() => processes.isRunning(1)).toThrow(/app\/koffi\.node isn't there/);
    });

    it('OSPROC-07: with no path given, the first question says so', () => {
        expect(() => osFor('win32').processes.list()).toThrow(/koffi\.node wasn't given/);
    });

    it('OSPROC-07: bind() loads kernel32 at once, and once', () => {
        const load = vi.fn(() => fakeKernel32().k32);
        const os = createWindowsOs(load, 999);
        os.bind();
        os.processes.list();
        expect(load).toHaveBeenCalledTimes(1);
        expect(() => osFor('win32', { koffiPath: '/x/koffi.node' }).bind()).toThrow(
            /x\/koffi\.node isn't there/,
        );
    });
});
