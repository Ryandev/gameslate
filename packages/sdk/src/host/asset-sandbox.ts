import fs from 'node:fs';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import {
    AssetListSchema,
    AssetResultSchema,
    type AssetList,
    type AssetOutputWire,
    type InputPick,
    type SandboxInputFile,
} from '../index.js';
import { QuickJsGuest, type HostFunction } from './quickjs-guest.js';
import type { WasmFile, WasmHostFunctions } from './wasm-host.js';

/*
 * A plugin's asset code in its own QuickJS runtime, for one extraction run. Its capabilities:
 * ranged reads of the files the core opened for this run, and handing back output bytes. No
 * paths, no writes: the job's writer validates and stores what comes back. Its WebAssembly
 * modules get one capability, `gameslate.input_read`, which reads an input range straight into
 * the module's memory.
 */

export const ASSET_LIMITS = {
    /* a whole campaign's levels, textures and atlas stay parsed for the run */
    memoryBytes: 1024 * 1024 * 1024,
    stackBytes: 1024 * 1024,
    loadMs: 10_000,
    /**
     * One asset. Extraction runs in a worker thread, away from the daemon, so this is a guard
     * against a plugin that never returns, not a speed target: a Zelda map layer with an HD
     * texture pack takes 40–70 s in the interpreter on a fast machine.
     */
    callMs: 600_000,
    /** the largest single input read */
    maxReadBytes: 64 * 1024 * 1024,
    /**
     * How many times over one sandbox may read each input, plus one largest read (SETTINGS-64),
     * so a plugin can't sweep a file again and again until `callMs` runs out, asset after asset.
     * Measured per builder (2026-12-16): Ocarina of Time reads at most 0.24 of oot.o2r and 0.07 of
     * its 3.8 GiB HD pack, The Wind Waker 0.12 of its disc. By their code, Donkey Kong 64, Diddy Kong Racing and Banjo-Kazooie read their ROM
     * twice (the map reader keeps it; the icons asset reads it again). A third pass is headroom.
     */
    inputReadPasses: 3,
    /** all output bytes of one asset */
    maxOutputBytes: 256 * 1024 * 1024,
    /** each WebAssembly module's memory, beside the interpreter's */
    wasmMemoryBytes: 1024 * 1024 * 1024,
} as const;

/** What asset code's WebAssembly may import from `gameslate`: an input range read into its
 * memory, `input_read(handle: i32, offset: i64, length: i32, ptr: i32)`. */
export function assetWasmFunctions(inputs: AssetInputs): WasmHostFunctions {
    return memory => ({
        input_read: (handle: unknown, offset: unknown, length: unknown, ptr: unknown) => {
            if (typeof handle !== 'number' || typeof length !== 'number' || typeof ptr !== 'number')
                throw new Error('input_read takes (i32 handle, i64 offset, i32 length, i32 ptr)');
            if (typeof offset !== 'bigint' && typeof offset !== 'number')
                throw new Error('input_read takes (i32 handle, i64 offset, i32 length, i32 ptr)');
            const view = memory();
            const at = ptr >>> 0;
            const count = length >>> 0;
            if (at + count > view.length)
                throw new Error("input_read past the end of the module's memory");
            inputs.readInto(handle, Number(offset), view.subarray(at, at + count));
        },
    });
}

/** The player's files for one run, opened by the core and read by range. */
/** An input's name as the plugin sees it: relative to the folder the player picked (`mods/x.o2r`),
 * or just the file's name when files were picked one by one. */
export const inputName = (file: string, root: string | undefined): string =>
    root ? path.relative(root, file).split(path.sep).join('/') : path.basename(file);

function openInput(file: string, name: string, flags: number): number {
    try {
        return fs.openSync(file, flags);
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ELOOP')
            throw new Error(
                `${name} is a link now: a picked folder's files are read only as themselves`,
                { cause: e },
            );
        throw e;
    }
}

/* Where a folder leads, as the core resolved it when it checked it: on Windows by Windows' own
 * resolution (the daemon's windows-folders.ts), whose letter case and long names the JS walk
 * doesn't give, so a folder checked there isn't taken to lead elsewhere (WINDOWS-09). */
export const realpathAsChecked = (
    dir: string,
    platform: NodeJS.Platform = process.platform,
): string => (platform === 'win32' ? fs.realpathSync.native(dir) : fs.realpathSync(dir));

/* A file's device and file id, whole: an NTFS file id is 64 bits, more than a number holds, and
 * on Windows (no O_NOFOLLOW) this check is the only guard against a swap (WINDOWS-09). */
interface FileId {
    dev: bigint;
    ino: bigint;
}

/* The folder `file` was listed from must still lead where the core checked it (a folder
 * swapped for a link since would lead out of it); returns the file's device and inode there.
 * Messages name only the last part: they reach the screens as the job's error. */
function checkStillLeads(file: string, checkedDirs: Readonly<Record<string, string>>): FileId {
    const dir = path.dirname(file);
    const checked = Object.hasOwn(checkedDirs, dir) ? checkedDirs[dir] : undefined;
    if (checked === undefined)
        throw new Error(`${path.basename(file)} isn't in a folder the core checked`);
    let real: string;
    try {
        real = realpathAsChecked(dir);
    } catch (e) {
        const code = e instanceof Error && 'code' in e ? String(e.code) : 'unreadable';
        throw new Error(`${path.basename(dir)} can't be read since it was checked (${code})`, {
            cause: e,
        });
    }
    if (real !== checked)
        throw new Error(`${path.basename(dir)} leads elsewhere since it was checked`);
    const there = fs.lstatSync(path.join(real, path.basename(file)), {
        throwIfNoEntry: false,
        bigint: true,
    });
    if (!there) throw new Error(`${path.basename(file)} is gone since it was checked`);
    return { dev: there.dev, ino: there.ino };
}

/* The opened file must be the one found in the checked folder: a parent swapped between that
 * check and the open gives another file, whose device and inode differ. */
function checkOpened(fd: number, file: string, was: FileId): void {
    const opened = fs.fstatSync(fd, { bigint: true });
    if (opened.dev !== was.dev || opened.ino !== was.ino)
        throw new Error(`${path.basename(file)} changed while it was opened`);
}

/** What one sandbox may read of an input of `size` bytes over its life (SETTINGS-64). */
export const inputReadBudget = (size: number): number =>
    ASSET_LIMITS.inputReadPasses * size + ASSET_LIMITS.maxReadBytes;

/** What the sandbox reads an input run through: handles, names and sizes, ranged reads that
 * obey the limits (SETTINGS-64), and the reason one was refused for its budget. */
export interface AssetInputs {
    describe(): SandboxInputFile[];
    read(handle: number, offset: number, length: number): Uint8Array;
    readInto(handle: number, offset: number, target: Uint8Array): void;
    readonly budgetBroken: string | null;
    close(): void;
}

interface CountedFile {
    name: string;
    size: number;
    readBytes: number;
}

/** The checks every input set makes before a byte is read: the same ones whether the bytes are in
 * a file or in memory, so the browser demo's limits are the daemon's. */
abstract class CheckedInputs<F extends CountedFile> implements AssetInputs {
    protected readonly files: F[] = [];
    private overBudget: string | null = null;

    /** what the guest sees: handles, names and sizes, never paths */
    describe(): SandboxInputFile[] {
        return this.files.map((f, i) => ({ handle: i + 1, name: f.name, size: f.size }));
    }

    read(handle: number, offset: number, length: number): Uint8Array {
        this.checkedFile(handle, offset, length);
        const out = new Uint8Array(length);
        this.readInto(handle, offset, out);
        return out;
    }

    abstract readInto(handle: number, offset: number, target: Uint8Array): void;
    abstract close(): void;

    protected checkedFile(handle: number, offset: number, length: number): F {
        const file = this.files[handle - 1];
        if (!file) throw new Error('no such input');
        if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0) {
            throw new Error('a read needs a whole-number offset and length');
        }
        if (length > ASSET_LIMITS.maxReadBytes) {
            throw new Error(`an input read of ${length} bytes is over the limit`);
        }
        if (offset + length > file.size) throw new Error(`a read past the end of ${file.name}`);
        if (file.readBytes + length > inputReadBudget(file.size)) {
            this.overBudget ??= `${file.name} was read more than ${ASSET_LIMITS.inputReadPasses} times over (its read budget is ${inputReadBudget(file.size)} bytes)`;
            throw new Error(this.overBudget);
        }
        file.readBytes += length;
        return file;
    }

    /** Why a read was refused for going over its file's read budget, once one was; else null. */
    get budgetBroken(): string | null {
        return this.overBudget;
    }
}

/**
 * Input files held as bytes in memory (the browser demo's: a game file the page already holds).
 * `reserved`: names of the core's own inputs (as `named` for `InputSet`); a file may not take one.
 */
export class BytesInputSet extends CheckedInputs<CountedFile & { bytes: Uint8Array }> {
    constructor(
        files: ReadonlyArray<{ name: string; bytes: Uint8Array }>,
        reserved: readonly string[] = [],
    ) {
        super();
        const seen = new Set<string>();
        for (const { name, bytes } of files) {
            if (reserved.includes(name)) {
                throw new Error(`a file is named ${name}, one of the core's own inputs`);
            }
            if (seen.has(name)) throw new Error(`two inputs are named ${name}`);
            seen.add(name);
            this.files.push({ name, bytes, size: bytes.length, readBytes: 0 });
        }
    }

    readInto(handle: number, offset: number, target: Uint8Array): void {
        const file = this.checkedFile(handle, offset, target.length);
        target.set(file.bytes.subarray(offset, offset + target.length));
    }

    close(): void {
        this.files.length = 0;
    }
}

export class InputSet extends CheckedInputs<CountedFile & { fd: number }> {
    /** `named`: files from outside the picked folder, under the name the plugin sees (the core's
     * registry data for the game, `registry/manifest.json`, and its `downloads/<id>`); a picked
     * file may not share one's name. `checkedDirs`: each folder the files were listed from, and
     * where it really led when the core checked it; a file whose folder leads elsewhere now is
     * refused */
    constructor(
        paths: readonly string[],
        root?: string,
        named: ReadonlyArray<{ path: string; name: string }> = [],
        checkedDirs?: Readonly<Record<string, string>>,
    ) {
        super();
        const checkedAt = new Map(
            checkedDirs ? paths.map(p => [p, checkStillLeads(p, checkedDirs)]) : [],
        );
        const picked = paths.map(p => ({ path: p, name: inputName(p, root) }));
        const clash = picked.find(f => named.some(n => n.name === f.name));
        if (clash)
            throw new Error(`a picked file is named ${clash.name}, one of the core's own inputs`);
        /* a folder's files were listed as plain files (not links); one swapped for a link since
         * would lead out of the checked folder, so it's opened only as itself (O_NOFOLLOW) */
        const flags = root
            ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
            : fs.constants.O_RDONLY;
        const all = [
            ...picked.map(f => ({ ...f, flags })),
            ...named.map(f => ({ ...f, flags: fs.constants.O_RDONLY })),
        ];
        try {
            for (const { path: p, name, flags: how } of all) {
                const fd = openInput(p, name, how);
                this.files.push({ fd, name, size: fs.fstatSync(fd).size, readBytes: 0 });
                const was = checkedAt.get(p);
                if (was !== undefined) checkOpened(fd, p, was);
            }
        } catch (e) {
            /* the daemon runs for days: close what was opened before the one that failed */
            this.close();
            throw e;
        }
    }

    /** Reads `target.length` bytes from `offset` into `target` (a WebAssembly module's memory). */
    readInto(handle: number, offset: number, target: Uint8Array): void {
        const file = this.checkedFile(handle, offset, target.length);
        fs.readSync(file.fd, target, 0, target.length, offset);
    }

    close(): void {
        for (const f of this.files) fs.closeSync(f.fd);
        this.files.length = 0;
    }
}

export interface BuiltAsset {
    outputs: AssetOutputWire[];
    /** the bytes outputs refer to by index */
    binaries: Uint8Array[];
}

export class AssetSandbox {
    private readonly guest: QuickJsGuest;
    private binaries: Uint8Array[] = [];
    private binaryBytes = 0;

    private readonly name: string;
    private readonly inputs: AssetInputs;

    constructor(
        quickJs: QuickJSWASMModule,
        opts: {
            name: string;
            code: string;
            inputs: AssetInputs;
            log: (line: string) => void;
            /** the plugin's WebAssembly modules, checked against its manifest */
            wasm?: readonly WasmFile[];
            /** the clock the budgets are kept by (milliseconds, monotonic by default); a test passes its own */
            now?: () => number;
        },
    ) {
        const { name, code, log, wasm = [] } = opts;
        this.name = name;
        this.inputs = opts.inputs;
        this.guest = new QuickJsGuest(quickJs, {
            name,
            code,
            file: 'assets.js',
            limits: ASSET_LIMITS,
            apiGlobal: '__gsAssets',
            host: { __gsAssetsHost: this.capabilities() },
            wasm: {
                modules: wasm,
                functions: assetWasmFunctions(opts.inputs),
                maxMemoryBytes: ASSET_LIMITS.wasmMemoryBytes,
                maxReadBytes: ASSET_LIMITS.maxReadBytes,
            },
            log,
            ...(opts.now ? { now: opts.now } : {}),
        });
    }

    /** whether it broke a limit (out of memory, over budget) and refuses every call from now on */
    get switchedOff(): boolean {
        return this.guest.switchedOff;
    }

    games(): string[] {
        const games = this.guest.call('games', []);
        if (!Array.isArray(games) || !games.every(g => typeof g === 'string')) {
            throw new Error(`${this.name}: games() returned no list of ids`);
        }
        return games;
    }

    list(gameId: string, pick: InputPick): AssetList {
        const raw = this.call('listAssets', [gameId, JSON.stringify(this.inputs.describe()), pick]);
        if (typeof raw !== 'string') throw new Error(`${this.name}: listAssets returned no text`);
        return AssetListSchema.parse(JSON.parse(raw));
    }

    build(gameId: string, id: string): BuiltAsset {
        this.binaries = [];
        this.binaryBytes = 0;
        const raw = this.call('buildAsset', [gameId, id, JSON.stringify(this.inputs.describe())]);
        if (typeof raw !== 'string') throw new Error(`${this.name}: buildAsset returned no text`);
        const parsed: unknown = JSON.parse(raw);
        const { outputs } = AssetResultSchema.parse({ outputs: parsed });
        return { outputs, binaries: this.binaries };
    }

    dispose(): void {
        this.guest.dispose();
    }

    /* A read over its file's budget fails the call and switches the sandbox off, even if the
     * guest caught the error: a result built from refused reads isn't the plugin's whole build. */
    private call(fn: string, args: ReadonlyArray<string | number>): unknown {
        let result: unknown;
        try {
            result = this.guest.call(fn, args);
        } catch (e) {
            this.throwIfOverBudget();
            throw e;
        }
        this.throwIfOverBudget();
        return result;
    }

    private throwIfOverBudget(): void {
        const over = this.inputs.budgetBroken;
        if (over !== null) throw this.guest.breakLimit(over);
    }

    private capabilities(): Record<string, HostFunction> {
        const vm = () => this.guest.vm;
        return {
            inputRead: (handle, offset, length) => {
                const bytes = this.inputs.read(
                    vm().getNumber(handle),
                    vm().getNumber(offset),
                    vm().getNumber(length),
                );
                return vm().newArrayBuffer(bytes.buffer);
            },
            emitBinary: data => {
                const lifetime = vm().getArrayBuffer(data);
                const bytes = lifetime.value.slice();
                lifetime.dispose();
                this.binaryBytes += bytes.length;
                if (this.binaryBytes > ASSET_LIMITS.maxOutputBytes) {
                    throw new Error('this asset is over its output quota');
                }
                this.binaries.push(bytes);
                return vm().newNumber(this.binaries.length - 1);
            },
        };
    }
}
