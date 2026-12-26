import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    emulatorProcesses,
    isEmulatorExecutable,
    READ_ACCESS,
    WindowsProcessMemory,
    type Kernel32,
    type RegionInfo,
} from './windows-memory.js';
import type { ProcessEntry } from '../os.js';
import { loadKernel32 } from './windows-kernel32.js';

const MEM_COMMIT = 0x1000;
const MEM_RESERVE = 0x2000;
const MEM_FREE = 0x10000;
const PAGE_READWRITE = 0x04;
const PAGE_READONLY = 0x02;
const PAGE_NOACCESS = 0x01;
const PAGE_GUARD = 0x100;
const PAGE_EXECUTE = 0x10;
const STILL_ACTIVE = 259;

/* kernel32 as a test describes it: the processes, one process's regions and bytes */
function fakeKernel32(opts: {
    processes?: ProcessEntry[];
    regions?: RegionInfo[];
    bytes?: Map<bigint, Uint8Array>;
    refuse?: number;
    queryError?: number;
}) {
    const calls = { opened: [] as Array<[number, number]>, closed: [] as bigint[] };
    let exit = STILL_ACTIVE;
    const regions = opts.regions ?? [];
    const k32: Kernel32 & { exit(code: number): void } = {
        exit: code => (exit = code),
        listProcesses: () => opts.processes ?? [],
        openProcess: (access, pid) => {
            calls.opened.push([access, pid]);
            return opts.refuse === undefined ? 0x1234n : 0n;
        },
        queryRegion: (_h, at) => regions.find(r => at >= r.base && at < r.base + r.size) ?? null,
        readMemory: (_h, address, target) => {
            for (const [start, data] of opts.bytes ?? []) {
                const at = Number(address - start);
                if (at >= 0 && at + target.length <= data.length) {
                    target.set(data.subarray(at, at + target.length));
                    return target.length;
                }
            }
            return 0;
        },
        exitCode: () => exit,
        closeHandle: h => void calls.closed.push(h),
        imagePath: () => {
            throw new Error('this test does not ask for a program path');
        },
        startTime: () => {
            throw new Error('this test does not ask for a start time');
        },
        /* a query past the regions fails as Windows' past the address space's end does (87) */
        lastError: () => opts.refuse ?? opts.queryError ?? 87,
    };
    return { k32, calls };
}

const RETROARCH: ProcessEntry = { pid: 40, parentPid: 1, exeName: 'retroarch.exe' };

describe('which processes are opened (WINMEM-02)', () => {
    it('lists only known emulators, never GameSlate itself, from a snapshot that opens none', () => {
        const { k32, calls } = fakeKernel32({
            processes: [
                { pid: 4, parentPid: 1, exeName: 'System' },
                { pid: 10, parentPid: 1, exeName: 'chrome.exe' },
                { pid: 11, parentPid: 1, exeName: 'steam.exe' },
                RETROARCH,
                { pid: 41, parentPid: 1, exeName: 'RetroArch.EXE' },
                { pid: 42, parentPid: 1, exeName: 'duckstation-qt-x64-ReleaseLTCG.exe' },
                { pid: 43, parentPid: 1, exeName: 'node.exe' },
                /* GameSlate's own process, whatever it's called */
                { pid: 99, parentPid: 1, exeName: 'retroarch.exe' },
            ],
        });
        expect(emulatorProcesses(k32, 99).map(p => p.pid)).toEqual([40, 41, 42]);
        expect(calls.opened).toEqual([]);
    });

    it('names the emulators by executable alone', () => {
        for (const name of [
            'retroarch.exe',
            'duckstation-qt-x64-ReleaseLTCG.exe',
            'duckstation-qt-x64-Release.exe',
            'duckstation-nogui-x64-ReleaseLTCG.exe',
        ]) {
            expect(isEmulatorExecutable(name)).toBe(true);
        }
        for (const name of [
            'retroarch.exe.bak',
            'notretroarch.exe',
            'duckstation-updater.exe',
            'lsass.exe',
            'retroarch',
        ]) {
            expect(isEmulatorExecutable(name)).toBe(false);
        }
    });

    it('refuses to open anything else, before asking Windows', () => {
        const { k32, calls } = fakeKernel32({});
        expect(() =>
            WindowsProcessMemory.open(k32, { pid: 7, parentPid: 1, exeName: 'lsass.exe' }),
        ).toThrow("lsass.exe isn't an emulator GameSlate reads");
        expect(calls.opened).toEqual([]);
    });
});

describe('opening and reading (WINMEM-01, 03)', () => {
    it('WINMEM-01: asks for read and query rights only', () => {
        const { k32, calls } = fakeKernel32({});
        const mem = WindowsProcessMemory.open(k32, RETROARCH);
        expect(mem).toBeInstanceOf(WindowsProcessMemory);
        expect(calls.opened).toEqual([[0x0010 | 0x0400, 40]]);
        expect(READ_ACCESS).toBe(0x0410);
    });

    it("WINMEM-01: says Windows' error when it refuses (an emulator run as administrator)", () => {
        const { k32 } = fakeKernel32({ refuse: 5 });
        expect(WindowsProcessMemory.open(k32, RETROARCH)).toEqual({ refused: 5 });
    });

    it('WINMEM-03: lists committed, readable regions only, walking the whole address space', () => {
        const region = (base: bigint, size: bigint, state: number, protect: number) => ({
            base,
            size,
            state,
            protect,
            type: 0x20000,
            allocationBase: base,
        });
        const { k32 } = fakeKernel32({
            regions: [
                region(0n, 0x10000n, MEM_FREE, PAGE_NOACCESS),
                region(0x10000n, 0x200000n, MEM_COMMIT, PAGE_READWRITE),
                region(0x210000n, 0x1000n, MEM_COMMIT, PAGE_READWRITE | PAGE_GUARD),
                region(0x211000n, 0x1000n, MEM_COMMIT, PAGE_NOACCESS),
                region(0x212000n, 0x1000n, MEM_COMMIT, PAGE_EXECUTE),
                region(0x213000n, 0x10000n, MEM_RESERVE, PAGE_READWRITE),
                region(0x223000n, 0x1000n, MEM_COMMIT, PAGE_READONLY),
                region(0x7ff000000000n, 0x1000n, MEM_COMMIT, PAGE_READWRITE),
            ],
        });
        const mem = WindowsProcessMemory.open(k32, RETROARCH);
        if (!(mem instanceof WindowsProcessMemory)) throw new Error('not opened');
        /* the gap between 0x224000 and 0x7ff000000000 isn't described: the walk ends there, as
         * VirtualQueryEx past the last region does */
        expect(mem.regions()).toEqual([
            { start: 0x10000n, end: 0x210000n },
            { start: 0x223000n, end: 0x224000n },
        ]);
    });

    it("WINMEM-03: a region that doesn't move the walk on fails, rather than loop", () => {
        const { k32 } = fakeKernel32({});
        k32.queryRegion = () => ({
            base: 0n,
            size: 0n,
            state: MEM_COMMIT,
            protect: PAGE_READWRITE,
            type: 0x20000,
            allocationBase: 0n,
        });
        const mem = WindowsProcessMemory.open(k32, RETROARCH);
        if (!(mem instanceof WindowsProcessMemory)) throw new Error('not opened');
        expect(() => mem.regions()).toThrow(
            'VirtualQueryEx described 0x0 as a region ending at 0x0',
        );
    });

    it('WINMEM-03: a read gives every byte asked for, or nothing', () => {
        const data = Uint8Array.from({ length: 32 }, (_, i) => i);
        const { k32 } = fakeKernel32({ bytes: new Map([[0x5000n, data]]) });
        const mem = WindowsProcessMemory.open(k32, RETROARCH);
        if (!(mem instanceof WindowsProcessMemory)) throw new Error('not opened');
        expect(mem.read(0x5004n, 4)).toEqual(Uint8Array.of(4, 5, 6, 7));
        /* runs past what's there: a part read is no read */
        expect(mem.read(0x501cn, 8)).toBeNull();
        expect(mem.read(0x5000n, 0)).toBeNull();
    });

    it('WINMEM-06: knows when the emulator exits, and closes its handle once', () => {
        const { k32, calls } = fakeKernel32({ bytes: new Map([[0n, new Uint8Array(8)]]) });
        const mem = WindowsProcessMemory.open(k32, RETROARCH);
        if (!(mem instanceof WindowsProcessMemory)) throw new Error('not opened');
        expect(mem.running()).toBe(true);
        k32.exit(0);
        expect(mem.running()).toBe(false);
        mem.close();
        mem.close();
        expect(calls.closed).toEqual([0x1234n]);
        /* a search still running on it fails, rather than finish as if the memory were empty */
        expect(() => mem.read(0n, 4)).toThrow("PID 40's handle is closed");
        expect(() => mem.regions()).toThrow("PID 40's handle is closed");
        expect(() => mem.running()).toThrow("PID 40's handle is closed");
    });

    it("WINMEM-06: an exit code Windows can't give fails, rather than read as exited", () => {
        const { k32 } = fakeKernel32({ queryError: 6 });
        k32.exitCode = () => null;
        const mem = WindowsProcessMemory.open(k32, RETROARCH);
        if (!(mem instanceof WindowsProcessMemory)) throw new Error('not opened');
        expect(() => mem.running()).toThrow('GetExitCodeProcess failed (error 6)');
    });

    it('WINMEM-03: a query that fails before the end of the address space fails the walk', () => {
        const { k32 } = fakeKernel32({ queryError: 6 });
        const mem = WindowsProcessMemory.open(k32, RETROARCH);
        if (!(mem instanceof WindowsProcessMemory)) throw new Error('not opened');
        expect(() => mem.regions()).toThrow('VirtualQueryEx failed at 0x0 (error 6)');
    });
});

describe('koffi (WINMEM-09)', () => {
    it('fails loudly, naming the file, when koffi.node is missing', () => {
        expect(() => loadKernel32('/home/user/GameSlate/app/koffi.node')).toThrow(
            "/home/user/GameSlate/app/koffi.node isn't there: GameSlate reads emulators' memory on Windows through it",
        );
    });

    it("fails loudly, naming the file, when it isn't koffi", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-koffi-'));
        const file = path.join(dir, 'koffi.cjs');
        try {
            fs.writeFileSync(file, 'module.exports = { load: () => null };\n');
            expect(() => loadKernel32(file)).toThrow(`${file} isn't koffi's native module`);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
