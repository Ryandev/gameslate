/*
 * A plugin's own WebAssembly modules ("Closing the sandbox" item 3 in
 * docs/plugin-architecture.md), for work too slow in the QuickJS interpreter. The host's V8
 * compiles and runs them, and the plugin's QuickJS code calls their exports with numbers and
 * copies byte ranges in and out of their memory (quickjs-guest.ts bridges the two).
 *
 * What keeps them as boxed in as the QuickJS code:
 * - Imports: a module may import only `env.memory` and the sandbox's capabilities as functions
 *   from one of WASM_HOST_MODULES (the allow-list). No WASI, no other function, table or global:
 *   checked with `WebAssembly.Module.imports` when the plugin loads and again when the module is
 *   instantiated.
 * - Memory: the core owns it. A module that defines its own memory is refused (its maximum
 *   couldn't be enforced); the one it imports is created with the sandbox's maximum, so a
 *   `memory.grow` past it returns -1.
 * - Time: every call, and the instantiation (a start function), runs under the guest call's
 *   deadline in a `vm` script with a timeout, whose watchdog stops V8 mid-loop. A module that was
 *   stopped is never called again and its guest is switched off.
 * - Values: only numbers cross; an export that returns anything else (a function reference) is
 *   refused, so no host object reaches the guest.
 */

import { guard } from '../guard.js';

export const WASM_PAGE_BYTES = 64 * 1024;
/** the one memory a module may import: what wasm-ld (Rust, C) and AssemblyScript name it with
 * --import-memory */
const MEMORY_MODULE = 'env';
const MEMORY_NAME = 'memory';
/** The names a module may import the sandbox's capabilities from, the same functions behind each:
 * the project's old name, which released plugins ask for, and its new one. The old one goes once
 * no released plugin imports from it. */
export const WASM_HOST_MODULES: readonly string[] = ['gameslate', 'mabel'];
/** the largest module a plugin may bundle */
export const WASM_MAX_MODULE_BYTES = 8 * 1024 * 1024;

export interface WasmFile {
    file: string;
    bytes: Uint8Array<ArrayBuffer>;
}

/** A sandbox's capabilities as functions a module imports from one of WASM_HOST_MODULES, given a
 * view of the module's memory as it is now (memory.grow replaces the buffer). */
export type WasmHostFunctions = (
    memory: () => Uint8Array,
) => Record<string, WebAssembly.ImportValue>;

export interface WasmSetup {
    modules: readonly WasmFile[];
    functions: WasmHostFunctions;
    /** the most memory one module's instance may have */
    maxMemoryBytes: number;
    /** the largest range one `read` copies out to the guest */
    maxReadBytes: number;
}

/** The function names a sandbox's modules may import from WASM_HOST_MODULES. */
export const wasmImportNames = (functions: WasmHostFunctions): ReadonlySet<string> =>
    new Set(Object.keys(functions(() => new Uint8Array(0))));

interface MemoryLimits {
    minPages: number;
    maxPages: number | null;
}

/* A cursor over a module's bytes: LEB128 numbers and names. */
class ModuleReader {
    pos = 8; /* past the magic number and version */

    constructor(readonly bytes: Uint8Array) {}

    byte(): number {
        const byte = this.bytes[this.pos++];
        guard(byte !== undefined, 'a read past the end of the module');
        return byte;
    }

    u32(): number {
        let result = 0;
        for (let shift = 0; ; shift += 7) {
            const byte = this.byte();
            result += (byte & 0x7f) * 2 ** shift;
            if (byte < 0x80) return result;
        }
    }

    skipName(): void {
        const length = this.u32();
        this.pos += length;
    }
}

type ImportedMemory = MemoryLimits | 'unsupported' | null;

/* The import section's memory, if any. Only called on imports that passed the allow-list, so
 * they are functions and memories only. */
function importedMemory(r: ModuleReader): ImportedMemory {
    for (let n = r.u32(); n > 0; n--) {
        r.skipName();
        r.skipName();
        const kind = r.byte();
        if (kind === 0) r.u32();
        else if (kind !== 2) throw new Error(`an import of kind ${kind} got past the allow-list`);
        else {
            const flags = r.byte();
            /* 0: min only; 1: min and max; anything else is shared or 64-bit */
            if (flags !== 0 && flags !== 1) return 'unsupported';
            const minPages = r.u32();
            /* one memory at most: the allow-list has one name and refuses it twice */
            return { minPages, maxPages: flags === 1 ? r.u32() : null };
        }
    }
    return null;
}

/* What the binary says about memory, which `WebAssembly.Module` doesn't reflect: whether it
 * defines one, and the limits of the one it imports. */
function memoryLayout(bytes: Uint8Array): { defines: boolean; imported: ImportedMemory } {
    const r = new ModuleReader(bytes);
    let defines = false;
    let imported: ImportedMemory = null;
    while (r.pos < bytes.length) {
        const id = r.byte();
        const size = r.u32();
        const end = r.pos + size;
        if (id === 5) defines = r.u32() > 0;
        if (id === 2) imported = importedMemory(r);
        r.pos = end;
    }
    return { defines, imported };
}

/**
 * Why `bytes` can't run in a sandbox whose capabilities are `allowed` (function names imported
 * from one of WASM_HOST_MODULES) and whose modules get at most `maxMemoryBytes`, or null.
 */
export function wasmModuleProblem(
    bytes: Uint8Array<ArrayBuffer>,
    allowed: ReadonlySet<string>,
    maxMemoryBytes: number,
): string | null {
    const checked = checkedModule(bytes, allowed, maxMemoryBytes);
    return typeof checked === 'string' ? checked : null;
}

/* Why a module's imports are outside the allow-list, or null. */
function importProblem(compiled: WebAssembly.Module, allowed: ReadonlySet<string>): string | null {
    const seen = new Set<string>();
    const hosts = new Set<string>();
    for (const imp of WebAssembly.Module.imports(compiled)) {
        const name = `${imp.module}.${imp.name}`;
        const isMemory =
            imp.module === MEMORY_MODULE && imp.name === MEMORY_NAME && imp.kind === 'memory';
        const isCapability =
            WASM_HOST_MODULES.includes(imp.module) &&
            allowed.has(imp.name) &&
            imp.kind === 'function';
        if (!isMemory && !isCapability) {
            const offered = [...allowed].flatMap(fn => WASM_HOST_MODULES.map(h => `${h}.${fn}`));
            const list = [`${MEMORY_MODULE}.${MEMORY_NAME}`, ...offered].join(', ');
            return `it imports ${name} (${imp.kind}); a module may import only ${list}`;
        }
        if (seen.has(name)) return `it imports ${name} twice`;
        seen.add(name);
        if (isCapability) hosts.add(imp.module);
    }
    /* the same read under both names is the same import twice */
    if (hosts.size > 1) return `it imports from two names (${[...hosts].join(', ')}): use one`;
    return null;
}

/* The compiled module, or why it can't run (see wasmModuleProblem). */
function checkedModule(
    bytes: Uint8Array<ArrayBuffer>,
    allowed: ReadonlySet<string>,
    maxMemoryBytes: number,
): WebAssembly.Module | string {
    if (bytes.byteLength > WASM_MAX_MODULE_BYTES)
        return `it is over ${WASM_MAX_MODULE_BYTES} bytes`;
    if (!WebAssembly.validate(bytes)) return 'it is not a valid WebAssembly module';
    const compiled = new WebAssembly.Module(bytes);
    const refused = importProblem(compiled, allowed);
    if (refused !== null) return refused;
    const layout = memoryLayout(bytes);
    if (layout.defines)
        return 'it defines its own memory: import env.memory instead (link with --import-memory)';
    if (layout.imported === 'unsupported') return 'its memory is shared or 64-bit';
    if (layout.imported && layout.imported.minPages * WASM_PAGE_BYTES > maxMemoryBytes)
        return `it starts with more memory than a module may have (${maxMemoryBytes} bytes)`;
    return compiled;
}

const TIMEOUT_CODE = 'MABEL_WASM_TIMEOUT';

/**
 * Thrown by a watchdog when `fn` ran past its budget and was stopped. Recognised by its `code`,
 * not by `instanceof`: a plugin repository can carry its own copy of the sdk, and a timeout from
 * the other copy must still switch the overrunning module off.
 */
export class WasmTimeout extends Error {
    readonly code = TIMEOUT_CODE;
}

/** Whether `e` is the watchdog's: what it ran was stopped halfway. */
export const isWasmTimeout = (e: unknown): boolean =>
    typeof e === 'object' && e !== null && 'code' in e && e.code === TIMEOUT_CODE;

/**
 * What stops a WebAssembly module that never returns, even inside a loop with no calls in it. Node
 * has one (a `vm` script with a timeout, wasm-host.ts); a page does not on its main thread, and a
 * host without one runs no plugin WebAssembly at all (the browser demo's Worker is stopped from
 * outside instead).
 */
export interface WasmWatchdog {
    /** `what` names the call in an error ("add.wasm add") */
    run<T>(ms: number, fn: () => T, what: string): T;
    /** how long this thread has worked, in milliseconds: what other programs take of the PC isn't in it */
    workedMs(): number;
}

let watchdog: WasmWatchdog | null = null;
/* whether `runWatched` is running now: one watchdog inside another is refused, since code that runs
 * past both their times uses both up with its one stop */
let isWatching = false;

/**
 * Installed once, by a Node entry (wasm-host.ts importing itself): a second, different watchdog
 * is refused, so nothing in the process can swap the one that stops a runaway module for one that
 * stops nothing. Not part of the package's exports (wasm-host.ts leaves it out).
 */
export function setWasmWatchdog(w: WasmWatchdog): void {
    guard(watchdog === null || watchdog === w, 'a WebAssembly watchdog is already installed');
    watchdog = w;
}

/** `fn`, stopped after `ms` wherever it is, where this host has a watchdog; a page has none, and its
 * Worker is stopped from outside. Stopped, it throws what `isWasmTimeout` knows. */
export function runWatched<T>(ms: number, fn: () => T, what: string): T {
    if (!watchdog) return fn();
    guard(!isWatching, 'one watched call inside another');
    isWatching = true;
    try {
        return watchdog.run(ms, fn, what);
    } finally {
        isWatching = false;
    }
}

/** How long this thread has worked; a page can't know, and counts the time that passes. */
export const workedMs = (): number => watchdog?.workedMs() ?? performance.now();

interface Instance {
    exports: WebAssembly.Exports;
    memory: WebAssembly.Memory | null;
}

/** One sandbox's modules, instantiated when first used and called within a time budget. */
export class WasmInstances {
    private readonly instances = new Map<string, Instance>();
    private stopped: string | null = null;
    private readonly allowed: ReadonlySet<string>;

    constructor(
        private readonly setup: WasmSetup,
        /** called once when a module overran its budget and was stopped */
        private readonly onStopped: (reason: string) => void,
    ) {
        this.allowed = wasmImportNames(setup.functions);
    }

    /** Calls export `fn` of `file` with numbers; its number result (undefined for none). */
    call(file: string, fn: string, args: readonly number[], ms: number): number | undefined {
        return this.timed(ms, `${file} ${fn}`, () => {
            const { exports } = this.instance(file);
            const exported = exports[fn];
            /* an exports object has no prototype, so only its own names are found */
            guard(typeof exported === 'function', `${file} exports no function ${fn}`);
            return numberResult(file, fn, Reflect.apply(exported, undefined, args));
        });
    }

    /** A copy of `length` bytes of `file`'s memory from `ptr`. */
    read(file: string, ptr: number, length: number, ms: number): Uint8Array {
        /* the copy lands in the interpreter's heap outside its memory limit, like an input read */
        guard(
            !(length > this.setup.maxReadBytes),
            `a WebAssembly read of ${length} bytes is over the limit`,
        );
        return this.timed(ms, file, () => this.range(file, ptr, length).slice());
    }

    write(file: string, ptr: number, bytes: Uint8Array, ms: number): void {
        this.timed(ms, file, () => this.range(file, ptr, bytes.length).set(bytes));
    }

    memoryBytes(file: string, ms: number): number {
        return this.timed(ms, file, () => this.memoryOf(file).buffer.byteLength);
    }

    private memoryOf(file: string): WebAssembly.Memory {
        const { memory } = this.instance(file);
        guard(memory, `${file} has no memory (it imports no env.memory)`);
        return memory;
    }

    private range(file: string, ptr: number, length: number): Uint8Array {
        const memory = new Uint8Array(this.memoryOf(file).buffer);
        guard(
            Number.isInteger(ptr) && Number.isInteger(length) && !(ptr < 0) && !(length < 0),
            'a memory range needs a whole-number pointer and length',
        );
        guard(!(ptr + length > memory.length), `a range past the end of ${file}'s memory`);
        return memory.subarray(ptr, ptr + length);
    }

    private instance(file: string): Instance {
        const existing = this.instances.get(file);
        if (existing) return existing;
        const found = this.setup.modules.find(m => m.file === file);
        guard(found, `the plugin bundles no WebAssembly module ${file}`);
        const { maxMemoryBytes } = this.setup;
        const compiled = checkedModule(found.bytes, this.allowed, maxMemoryBytes);
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed string itself; a guard() closure can't narrow it */
        if (typeof compiled === 'string') throw new Error(`${file}: ${compiled}`);
        const limits = memoryLayout(found.bytes).imported;
        guard(limits !== 'unsupported', `${file}: its memory is shared or 64-bit`);
        const capPages = Math.floor(maxMemoryBytes / WASM_PAGE_BYTES);
        const memory = limits
            ? new WebAssembly.Memory({
                  initial: limits.minPages,
                  maximum: Math.min(capPages, limits.maxPages ?? capPages),
              })
            : null;
        const view = () => {
            guard(memory, `${file} has no memory (it imports no env.memory)`);
            return new Uint8Array(memory.buffer);
        };
        const functions = this.setup.functions(view);
        const imports: WebAssembly.Imports = {
            [MEMORY_MODULE]: memory ? { [MEMORY_NAME]: memory } : {},
            ...Object.fromEntries(WASM_HOST_MODULES.map(host => [host, functions])),
        };
        const instance = new WebAssembly.Instance(compiled, imports);
        const made = { exports: instance.exports, memory };
        this.instances.set(file, made);
        return made;
    }

    /* `run` with a watchdog: past `ms` V8 is stopped wherever it is, even inside a loop with no
     * calls in it, and the error comes back here. A long straight run of its instructions ends first,
     * however long it is, so no module runs as its plugin loads (quickjs-guest-core.ts). */
    private timed<T>(ms: number, what: string, run: () => T): T {
        guard(!this.stopped, `WebAssembly is switched off: ${this.stopped}`);
        const timeout = Math.ceil(ms);
        guard(!(timeout < 1), `no time left in the budget for ${what}`);
        guard(
            watchdog,
            `${what}: this host has no way to stop a WebAssembly module that never returns, so it runs none`,
        );
        try {
            return runWatched(timeout, run, what);
        } catch (e) {
            if (isWasmTimeout(e)) {
                this.stopped = `${what} ran past its ${timeout} ms budget and was stopped`;
                this.instances.clear();
                this.onStopped(this.stopped);
                throw new Error(this.stopped);
            }
            throw e;
        }
    }
}

function numberResult(file: string, fn: string, value: unknown): number | undefined {
    if (typeof value === 'number' || value === undefined) return value;
    if (typeof value === 'bigint' && Number.isSafeInteger(Number(value))) return Number(value);
    throw new Error(`${file} ${fn} returned something other than a number`);
}
