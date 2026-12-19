import fs from 'node:fs';
import { createRequire } from 'node:module';
import type * as Koffi from 'koffi';
import type { ProcessEntry } from '../os.js';
import type { Kernel32, RegionInfo } from './windows-memory.js';

/*
 * kernel32's calls bound through koffi (docs/specs/windows-memory.md). koffi's native file is
 * built by GameSlate's own CI from koffi's source (never its prebuilt binaries) and sits beside the
 * daemon's bundle; it is loaded by path, without koffi's JS loader, whose search paths assume
 * npm's layout (WINMEM-09). Every value koffi hands back is checked here, so windows-memory.ts
 * works with plain types. Run only on Windows: the live test (windows-kernel32.test.ts) calls it.
 */

/** koffi's API, as its own types give it. */
export type KoffiModule = typeof Koffi;

/* The file's exports, checked before use: a file by that name that isn't koffi fails here. */
function isKoffi(value: unknown): value is KoffiModule {
    if (typeof value !== 'object' || value === null) return false;
    return ['load', 'struct', 'array', 'sizeof'].every(
        name => name in value && typeof Reflect.get(value, name) === 'function',
    );
}

/* koffi gives a 64-bit integer as a number when it fits, else a bigint */
function asBigInt(value: unknown, what: string): bigint {
    if (typeof value === 'bigint') return value;
    if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
    throw new Error(`koffi gave ${what} as ${typeof value}, not an integer`);
}

function asNumber(value: unknown, what: string): number {
    if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
    if (typeof value === 'bigint' && value <= BigInt(Number.MAX_SAFE_INTEGER)) {
        return Number(value);
    }
    throw new Error(`koffi gave ${what} as ${typeof value}, not an integer`);
}

function field(record: unknown, name: string): unknown {
    if (typeof record !== 'object' || record === null) {
        throw new Error(`koffi gave a structure as ${typeof record}`);
    }
    return Reflect.get(record, name);
}

const TH32CS_SNAPPROCESS = 0x2;
/* INVALID_HANDLE_VALUE, (HANDLE)-1, as an unsigned pointer-sized integer */
const INVALID_HANDLE = 0xffff_ffff_ffff_ffffn;
const MAX_PATH = 260;
/* x64 sizes, so a declaration koffi lays out differently fails at load, not as garbage reads */
const MBI_BYTES = 48;
const PROCESSENTRY32W_BYTES = 568;

/**
 * koffi's native file at `koffiPath` (beside the bundle in the tester's zip), checked to be koffi.
 * `usedFor` says what GameSlate needs it for, in the error when it's missing.
 */
export function loadKoffi(koffiPath: string, usedFor: string): KoffiModule {
    if (!fs.existsSync(koffiPath)) {
        throw new Error(
            `${koffiPath} isn't there: GameSlate ${usedFor} on Windows through it (it comes in the Windows zip, beside gameslate.mjs)`,
        );
    }
    const koffi: unknown = createRequire(import.meta.url)(koffiPath);
    if (!isKoffi(koffi)) throw new Error(`${koffiPath} isn't koffi's native module`);
    return koffi;
}

/** kernel32 through koffi's native file at `koffiPath` (beside the bundle in the tester's zip). */
export function loadKernel32(koffiPath: string): Kernel32 {
    return bindKernel32(loadKoffi(koffiPath, "reads emulators' memory"));
}

/* The two structures, laid out as x64 Windows does (checked by size). */
function declareStructs(koffi: KoffiModule): void {
    const mbi = koffi.struct('MEMORY_BASIC_INFORMATION', {
        BaseAddress: 'uintptr_t',
        AllocationBase: 'uintptr_t',
        AllocationProtect: 'uint32_t',
        PartitionId: 'uint16_t',
        RegionSize: 'uintptr_t',
        State: 'uint32_t',
        Protect: 'uint32_t',
        Type: 'uint32_t',
    });
    const entry = koffi.struct('PROCESSENTRY32W', {
        dwSize: 'uint32_t',
        cntUsage: 'uint32_t',
        th32ProcessID: 'uint32_t',
        th32DefaultHeapID: 'uintptr_t',
        th32ModuleID: 'uint32_t',
        cntThreads: 'uint32_t',
        th32ParentProcessID: 'uint32_t',
        pcPriClassBase: 'int32_t',
        dwFlags: 'uint32_t',
        szExeFile: koffi.array('char16_t', MAX_PATH, 'String'),
    });
    if (koffi.sizeof(mbi) !== MBI_BYTES || koffi.sizeof(entry) !== PROCESSENTRY32W_BYTES) {
        throw new Error("koffi laid out the Windows structures at sizes x64 Windows doesn't use");
    }
}

/* The calls, by their C declarations: read and query only, nothing that writes or runs code. */
function declareCalls(koffi: KoffiModule) {
    const k32 = koffi.load('kernel32.dll');
    if (typeof Reflect.get(k32, 'func') !== 'function') {
        throw new Error(
            "koffi.node isn't the koffi GameSlate was built with: its library has no func",
        );
    }
    return {
        snapshot: k32.func(
            'uintptr_t __stdcall CreateToolhelp32Snapshot(uint32_t flags, uint32_t pid)',
        ),
        first: k32.func(
            'int __stdcall Process32FirstW(uintptr_t snap, _Inout_ PROCESSENTRY32W *e)',
        ),
        next: k32.func('int __stdcall Process32NextW(uintptr_t snap, _Inout_ PROCESSENTRY32W *e)'),
        open: k32.func(
            'uintptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)',
        ),
        query: k32.func(
            'uintptr_t __stdcall VirtualQueryEx(uintptr_t h, uintptr_t at, _Out_ MEMORY_BASIC_INFORMATION *mbi, uintptr_t len)',
        ),
        read: k32.func(
            'int __stdcall ReadProcessMemory(uintptr_t h, uintptr_t at, _Out_ uint8_t *buf, uintptr_t len, _Out_ uintptr_t *got)',
        ),
        exitCode: k32.func('int __stdcall GetExitCodeProcess(uintptr_t h, _Out_ uint32_t *code)'),
        close: k32.func('int __stdcall CloseHandle(uintptr_t h)'),
        lastError: k32.func('uint32_t __stdcall GetLastError()'),
    };
}

type Calls = ReturnType<typeof declareCalls>;

const blankEntry = () => ({
    dwSize: PROCESSENTRY32W_BYTES,
    cntUsage: 0,
    th32ProcessID: 0,
    th32DefaultHeapID: 0,
    th32ModuleID: 0,
    cntThreads: 0,
    th32ParentProcessID: 0,
    pcPriClassBase: 0,
    dwFlags: 0,
    szExeFile: '',
});

function entryOf(e: unknown): ProcessEntry {
    const exeName = field(e, 'szExeFile');
    if (typeof exeName !== 'string') throw new Error('koffi gave an executable name as no text');
    return {
        pid: asNumber(field(e, 'th32ProcessID'), 'a process id'),
        parentPid: asNumber(field(e, 'th32ParentProcessID'), 'a parent process id'),
        exeName,
    };
}

/* Every process in a Toolhelp snapshot, which opens none of them. */
function listProcesses(fn: Calls): ProcessEntry[] {
    const snap = asBigInt(fn.snapshot(TH32CS_SNAPPROCESS, 0), 'a snapshot handle');
    if (snap === INVALID_HANDLE) {
        throw new Error(
            `Windows listed no processes (error ${asNumber(fn.lastError(), 'an error')})`,
        );
    }
    try {
        const entries: ProcessEntry[] = [];
        const entry = blankEntry();
        for (let ok: unknown = fn.first(snap, entry); ok; ok = fn.next(snap, entry)) {
            entries.push(entryOf(entry));
            entry.dwSize = PROCESSENTRY32W_BYTES;
        }
        return entries;
    } finally {
        fn.close(snap);
    }
}

function queryRegion(fn: Calls, handle: bigint, address: bigint): RegionInfo | null {
    const mbi = {};
    if (asNumber(fn.query(handle, address, mbi, MBI_BYTES), 'a structure size') === 0) return null;
    return {
        base: asBigInt(field(mbi, 'BaseAddress'), 'a region address'),
        size: asBigInt(field(mbi, 'RegionSize'), 'a region size'),
        state: asNumber(field(mbi, 'State'), 'a region state'),
        protect: asNumber(field(mbi, 'Protect'), 'a region protection'),
    };
}

/* koffi names a type once per loaded module: a second binding of the same module (the OS layer
 * after a test's own reader) reuses the first */
const bound = new WeakMap<KoffiModule, Kernel32>();

function bindKernel32(koffi: KoffiModule): Kernel32 {
    const known = bound.get(koffi);
    if (known) return known;
    const k32 = newKernel32(koffi);
    bound.set(koffi, k32);
    return k32;
}

function newKernel32(koffi: KoffiModule): Kernel32 {
    declareStructs(koffi);
    const fn = declareCalls(koffi);
    return {
        listProcesses: () => listProcesses(fn),
        openProcess: (access, pid) => asBigInt(fn.open(access, 0, pid), 'a process handle'),
        queryRegion: (handle, address) => queryRegion(fn, handle, address),
        readMemory(handle, address, target) {
            const got: unknown[] = [0];
            const ok: unknown = fn.read(handle, address, target, target.length, got);
            return ok ? asNumber(got[0], 'a byte count') : 0;
        },
        exitCode(handle) {
            const code: unknown[] = [0];
            const ok: unknown = fn.exitCode(handle, code);
            return ok ? asNumber(code[0], 'an exit code') : null;
        },
        closeHandle: handle => void fn.close(handle),
        lastError: () => asNumber(fn.lastError(), 'an error code'),
    };
}
