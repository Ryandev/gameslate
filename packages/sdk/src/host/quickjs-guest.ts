import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import {
    newQuickJSWASMModuleFromVariant,
    newVariant,
    type QuickJSContext,
    type QuickJSHandle,
    type QuickJSRuntime,
    type QuickJSWASMModule,
} from 'quickjs-emscripten-core';
import type { SandboxWasmHostApi } from '../sandbox-protocol.js';
import { WasmInstances, type WasmSetup } from './wasm-host.js';

/*
 * One piece of plugin code in its own QuickJS runtime (WebAssembly): no file system, network,
 * process or module loader, only the host functions the caller installs. Every call has a time
 * budget and the runtime a memory cap. A guest that runs out of memory, is interrupted or overruns
 * its budget is switched off for good: its next call fails at once. A plugin's WebAssembly modules
 * (wasm-host.ts) are reached through `__gsWasm`, within the same budget.
 */

const WASM_FILE = 'quickjs.wasm';

/** The QuickJS engine: the copy next to the daemon's bundle, else the installed package's. */
export async function loadQuickJs(): Promise<QuickJSWASMModule> {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const bundled = path.join(here, WASM_FILE);
    const file = fs.existsSync(bundled)
        ? bundled
        : path.join(
              path.dirname(
                  createRequire(import.meta.url).resolve(
                      '@jitl/quickjs-wasmfile-release-sync/package.json',
                  ),
              ),
              'dist/emscripten-module.wasm',
          );
    const bytes = fs.readFileSync(file);
    const wasmBinary = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return newQuickJSWASMModuleFromVariant(newVariant(releaseSync, { wasmBinary }));
}

export interface GuestLimits {
    memoryBytes: number;
    stackBytes: number;
    loadMs: number;
    callMs: number;
}

export type HostFunction = (...args: QuickJSHandle[]) => QuickJSHandle | void;

/* Budgets are kept on a monotonic clock: WSL and NTP step the wall clock, and a step
 * forward interrupted a healthy plugin's load (2026-12-06). */
export const monotonicMs = (): number => performance.now();
export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const CORRUPTED_GUESTS: QuickJsGuest[] = [];

export class QuickJsGuest {
    readonly vm: QuickJSContext;
    private readonly runtime: QuickJSRuntime;
    private readonly api: QuickJSHandle;
    private disabled: string | null = null;
    /* a limit a host function enforces (not the time budget), broken during a call */
    private hostLimit: string | null = null;
    /* when the guest call running now must end, by `now` */
    private deadline = 0;
    private readonly now: () => number;
    /* runaway guest recursion exhausts the host's stack mid-call and leaves the runtime holding
     * objects it can't account for: freeing it then aborts the whole QuickJS module */
    private corrupted = false;

    constructor(
        quickJs: QuickJSWASMModule,
        private readonly opts: {
            name: string;
            code: string;
            file: string;
            limits: GuestLimits;
            /** the global the guest's entry sets (`exposeToHost` → `__gs`) */
            apiGlobal: string;
            /** host functions, by global object name (the guest's only capabilities) */
            host: Record<string, Record<string, HostFunction>>;
            /** the plugin's WebAssembly modules and what they may import */
            wasm?: WasmSetup;
            log: (line: string) => void;
            /** the clock the budgets are kept by (milliseconds, monotonic by default); a test passes its own */
            now?: () => number;
        },
    ) {
        this.now = opts.now ?? monotonicMs;
        this.runtime = quickJs.newRuntime();
        this.runtime.setMemoryLimit(opts.limits.memoryBytes);
        this.runtime.setMaxStackSize(opts.limits.stackBytes);
        this.vm = this.runtime.newContext();
        try {
            for (const [global, fns] of Object.entries(opts.host)) this.install(global, fns);
            if (opts.wasm) this.install('__gsWasm', this.wasmFunctions(opts.wasm));
            this.withBudget(opts.limits.loadMs, () => {
                const loaded = this.vm.evalCode(opts.code, `${opts.name}/${opts.file}`);
                if (loaded.error) throw this.guestError('loading', loaded.error);
                loaded.value.dispose();
            });
        } catch (e) {
            this.vm.dispose();
            this.runtime.dispose();
            throw e;
        }
        this.api = this.vm.getProp(this.vm.global, opts.apiGlobal);
        if (this.vm.typeof(this.api) !== 'object') {
            this.dispose();
            throw new Error(`${opts.name}: its ${opts.file} didn't expose itself to the core`);
        }
    }

    /** Calls a guest function within the budget; its JSON-able result, dumped to the host. */
    call(fn: string, args: ReadonlyArray<string | number>): unknown {
        if (this.disabled) throw new Error(`${this.opts.name} is switched off: ${this.disabled}`);
        const started = this.now();
        try {
            return this.withBudget(this.opts.limits.callMs, () => this.callGuest(fn, args));
        } catch (e) {
            const message = errorText(e);
            if (/maximum call stack/i.test(message)) this.corrupted = true;
            if (/interrupted|out of memory|stack overflow|maximum call stack/i.test(message))
                this.disable(message);
            throw e;
        } finally {
            const ms = this.now() - started;
            const budget = this.opts.limits.callMs;
            if (!this.disabled && ms > budget * 2) {
                this.disable(`${fn} took ${ms} ms (budget ${budget} ms)`);
            }
        }
    }

    /** whether it broke a limit and refuses every call from now on */
    get switchedOff(): boolean {
        return this.disabled !== null;
    }

    dispose(): void {
        if (this.corrupted) {
            /* never freed (see `corrupted`); kept referenced so the library's finaliser doesn't
             * free it either. Its memory goes with the thread or process. */
            CORRUPTED_GUESTS.push(this);
            return;
        }
        if (this.api.alive) this.api.dispose();
        this.vm.dispose();
        this.runtime.dispose();
    }

    /** Switches the guest off for a limit a host function enforces; the error to throw at it. */
    breakLimit(reason: string): Error {
        this.hostLimit ??= reason;
        if (!this.disabled) this.disable(reason);
        return new Error(reason);
    }

    /** whether a host function's limit (`breakLimit`) switched it off */
    get hostLimitBroken(): boolean {
        return this.hostLimit !== null;
    }

    private disable(reason: string): void {
        this.disabled = reason;
        this.opts.log(
            `[plugins] ${this.opts.name} broke a sandbox limit and is off until restart: ${reason}`,
        );
    }

    private callGuest(fn: string, args: ReadonlyArray<string | number>): unknown {
        const vm = this.vm;
        const fnHandle = vm.getProp(this.api, fn);
        const argHandles = args.map(a =>
            typeof a === 'string' ? vm.newString(a) : vm.newNumber(a),
        );
        const result = vm.callFunction(fnHandle, this.api, ...argHandles);
        fnHandle.dispose();
        argHandles.forEach(h => h.dispose());
        if (result.error) throw this.guestError(fn, result.error);
        const value: unknown = vm.dump(result.value);
        result.value.dispose();
        return value;
    }

    /* The guest's way into its WebAssembly: numbers and byte ranges, each call within what is
     * left of the guest call's budget. A module that overruns it switches the guest off, even if
     * the guest catches the error. */
    private wasmFunctions(setup: WasmSetup): Record<string, HostFunction> {
        const vm = this.vm;
        const wasm = new WasmInstances(setup, reason => this.disable(reason));
        const left = () => this.deadline - this.now();
        const text = (h: QuickJSHandle) => {
            if (vm.typeof(h) !== 'string')
                throw new Error('a WebAssembly file is named by a string');
            return vm.getString(h);
        };
        /* quickjs-emscripten reports anything but an ArrayBuffer as out of memory */
        const arrayBuffer = (h: QuickJSHandle) => {
            try {
                return vm.getArrayBuffer(h);
            } catch {
                throw new Error('WebAssembly write takes an ArrayBuffer');
            }
        };
        const num = (h: QuickJSHandle) => {
            if (vm.typeof(h) !== 'number') throw new Error('WebAssembly takes only numbers');
            return vm.getNumber(h);
        };
        return {
            call: (file, fn, ...args) => {
                const result = wasm.call(text(file), text(fn), args.map(num), left());
                return result === undefined ? undefined : vm.newNumber(result);
            },
            read: (file, ptr, length) =>
                vm.newArrayBuffer(wasm.read(text(file), num(ptr), num(length), left()).buffer),
            write: (file, ptr, data) => {
                const bytes = arrayBuffer(data);
                try {
                    wasm.write(text(file), num(ptr), bytes.value, left());
                } finally {
                    bytes.dispose();
                }
            },
            memoryBytes: file => vm.newNumber(wasm.memoryBytes(text(file), left())),
        } satisfies { [K in keyof SandboxWasmHostApi]: HostFunction };
    }

    private withBudget<T>(ms: number, run: () => T): T {
        const deadline = this.now() + ms;
        this.deadline = deadline;
        this.runtime.setInterruptHandler(() => this.now() > deadline);
        try {
            return run();
        } finally {
            this.runtime.removeInterruptHandler();
        }
    }

    private guestError(what: string, error: QuickJSHandle): Error {
        const dumped: unknown = this.vm.dump(error);
        error.dispose();
        const message =
            typeof dumped === 'object' && dumped !== null && 'message' in dumped
                ? String(dumped.message)
                : String(dumped);
        return new Error(`${this.opts.name}: ${what}: ${message}`);
    }

    private install(global: string, fns: Record<string, HostFunction>): void {
        const vm = this.vm;
        const host = vm.newObject();
        for (const [name, impl] of Object.entries(fns)) {
            const fn = vm.newFunction(name, impl);
            vm.setProp(host, name, fn);
            fn.dispose();
        }
        vm.setProp(vm.global, global, host);
        host.dispose();
    }
}
