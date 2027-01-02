import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import {
    AssetListSchema,
    AssetResultSchema,
    type AssetList,
    type AssetOutputWire,
    type InputPick,
    type SandboxInputFile,
} from '../index.js';
import { QuickJsGuest, type HostFunction } from './quickjs-guest-core.js';
import type { WasmFile, WasmHostFunctions } from './wasm-core.js';
import { guard } from '../guard.js';

/*
 * A plugin's asset code in its own QuickJS runtime, for one extraction run. Its capabilities:
 * ranged reads of the files the core opened for this run, and handing back output bytes. No
 * paths, no writes: the job's writer validates and stores what comes back. Its WebAssembly
 * modules get one capability, `mabel.input_read`, which reads an input range straight into
 * the module's memory.
 */

export const ASSET_LIMITS = {
    /* a whole campaign's levels, textures and atlas stay parsed for the run */
    memoryBytes: 1024 * 1024 * 1024,
    stackBytes: 1024 * 1024,
    loadMs: 10_000,
    loadWallMs: 15_000,
    /**
     * One asset. Extraction runs in a worker thread, away from the daemon, so this is a guard
     * against a plugin that never returns, not a speed target: a Zelda map layer with an HD
     * texture pack takes 40–70 s in the interpreter on a fast machine.
     */
    callMs: 600_000,
    /** the same by the clock on the wall, which is what stops a build (ASSETS-75 tries again one a busy PC held up) */
    callWallMs: 600_000,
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

/** What asset code may use while it is only asked its games, as its plugin loads: no file is read and
 * nothing is built, and no module runs. The released plugins' most is 24 MB (2027-01-01). */
export const ASSET_GAMES_MEMORY_BYTES = 64 * 1024 * 1024;

/** What asset code's WebAssembly may import from `mabel`: an input range read into its
 * memory, `input_read(handle: i32, offset: i64, length: i32, ptr: i32)`. */
export function assetWasmFunctions(inputs: AssetInputs): WasmHostFunctions {
    return memory => ({
        input_read: (handle: unknown, offset: unknown, length: unknown, ptr: unknown) => {
            guard(
                typeof handle === 'number' && typeof length === 'number' && typeof ptr === 'number',
                'input_read takes (i32 handle, i64 offset, i32 length, i32 ptr)',
            );
            guard(
                typeof offset === 'bigint' || typeof offset === 'number',
                'input_read takes (i32 handle, i64 offset, i32 length, i32 ptr)',
            );
            const view = memory();
            const at = ptr >>> 0;
            const count = length >>> 0;
            guard(!(at + count > view.length), "input_read past the end of the module's memory");
            inputs.readInto(handle, Number(offset), view.subarray(at, at + count));
        },
    });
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

export interface CountedFile {
    name: string;
    size: number;
    readBytes: number;
}

/** The checks every input set makes before a byte is read: the same ones whether the bytes are in
 * a file or in memory, so the browser demo's limits are the daemon's. */
export abstract class CheckedInputs<F extends CountedFile> implements AssetInputs {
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
        guard(file, 'no such input');
        guard(
            Number.isInteger(offset) && Number.isInteger(length) && !(offset < 0) && !(length < 0),
            'a read needs a whole-number offset and length',
        );
        guard(
            !(length > ASSET_LIMITS.maxReadBytes),
            `an input read of ${length} bytes is over the limit`,
        );
        guard(!(offset + length > file.size), `a read past the end of ${file.name}`);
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
            guard(
                !reserved.includes(name),
                `a file is named ${name}, one of the core's own inputs`,
            );
            guard(!seen.has(name), `two inputs are named ${name}`);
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

export interface BuiltAsset {
    outputs: AssetOutputWire[];
    /** the bytes outputs refer to by index */
    binaries: Uint8Array[];
}

export class AssetSandbox {
    private readonly guest: QuickJsGuest;
    private binaries: Uint8Array[] = [];
    private binaryBytes = 0;
    /* the asset being built and, once it broke the output limit, what to say about it */
    private building = '';
    private overOutput: string | null = null;
    private readonly maxOutputBytes: number;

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
            /** the most output bytes one asset may emit; a test lowers it (default `ASSET_LIMITS.maxOutputBytes`) */
            maxOutputBytes?: number;
            /** only asked its games: it has `ASSET_GAMES_MEMORY_BYTES`, not a build's memory */
            forGames?: boolean;
        },
    ) {
        const { name, code, log, wasm = [] } = opts;
        const memoryBytes = opts.forGames ? ASSET_GAMES_MEMORY_BYTES : ASSET_LIMITS.memoryBytes;
        this.name = name;
        this.maxOutputBytes = opts.maxOutputBytes ?? ASSET_LIMITS.maxOutputBytes;
        this.inputs = opts.inputs;
        this.guest = new QuickJsGuest(quickJs, {
            name,
            code,
            file: 'assets.js',
            limits: { ...ASSET_LIMITS, memoryBytes },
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
        /* asked as the plugin loads, on the daemon's thread: the load's time, not a build's */
        const games = this.guest.call('games', [], 'load');
        guard(
            Array.isArray(games) && games.every(g => typeof g === 'string'),
            `${this.name}: games() returned no list of ids`,
        );
        return games;
    }

    list(gameId: string, pick: InputPick): AssetList {
        const raw = this.call('listAssets', [gameId, JSON.stringify(this.inputs.describe()), pick]);
        guard(typeof raw === 'string', `${this.name}: listAssets returned no text`);
        return AssetListSchema.parse(JSON.parse(raw));
    }

    build(gameId: string, id: string): BuiltAsset {
        this.binaries = [];
        this.binaryBytes = 0;
        this.building = id;
        this.overOutput = null;
        const raw = this.call('buildAsset', [gameId, id, JSON.stringify(this.inputs.describe())]);
        guard(typeof raw === 'string', `${this.name}: buildAsset returned no text`);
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
        const over = this.inputs.budgetBroken ?? this.overOutput;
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
                if (this.binaryBytes > this.maxOutputBytes) {
                    this.overOutput ??= `${this.name}: asset ${this.building} had written ${this.binaryBytes} bytes of output, over the limit of ${this.maxOutputBytes} bytes; split the part or shrink its pictures`;
                    throw this.guest.breakLimit(this.overOutput);
                }
                this.binaries.push(bytes);
                return vm().newNumber(this.binaries.length - 1);
            },
        };
    }
}
