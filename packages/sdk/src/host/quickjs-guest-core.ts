import {
    type QuickJSContext,
    type QuickJSHandle,
    type QuickJSRuntime,
    type QuickJSWASMModule,
} from 'quickjs-emscripten-core';
import {
    HostHookSchema,
    MAX_PLUGIN_LINE,
    type HostHook,
    type PluginFaultKind,
} from '../problems.js';
import { GuestGrowth } from './guest-growth.js';
import { isHostStack, thrownParts } from './guest-throws.js';
import { guestWasm } from './guest-wasm.js';
import { engineStopped, watched, type CallTime } from './load-watch.js';
import { WasmInstances, workedMs, type WasmSetup } from './wasm-core.js';
import { guard } from '../guard.js';

/*
 * One piece of plugin code in its own QuickJS runtime (WebAssembly): no file system, network,
 * process or module loader, only the host functions the caller installs. Every call has a time
 * budget and the runtime a memory cap. A guest that runs out of memory, is interrupted or overruns
 * its budget is switched off for good: its next call fails at once. A plugin's WebAssembly modules
 * (wasm-host.ts) are reached through `__gsWasm`, within the same budget.
 */

export interface GuestLimits {
    memoryBytes: number;
    stackBytes: number;
    /** of the thread's own work, where the host can tell it */
    loadMs: number;
    /** by the clock on the wall */
    loadWallMs: number;
    /** of the thread's own work, where the host can tell it */
    callMs: number;
    /** by the clock on the wall */
    callWallMs: number;
}

/** A call's time: milliseconds of work, a time of its own (a poll's), or the load's, for a call that belongs to it. */
export type CallBudget = number | CallTime | 'load';

export type HostFunction = (...args: QuickJSHandle[]) => QuickJSHandle | void;

/* Budgets are kept on a monotonic clock: WSL and NTP step the wall clock, and a step
 * forward interrupted a healthy plugin's load (2026-12-06). */
export const monotonicMs = (): number => performance.now();
export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const ENGINE_STOPPED = 'its engine was stopped halfway through other code of the plugin';

/**
 * A guest call that failed, as the core classified it (docs/specs/reports.md, REPORTS-10): the
 * kind comes from what the host saw (its interrupt, a hook it refused, the engine's own error
 * object), never from the error's text. The message is kept for the PC's log only; a problem
 * record takes the kind, the hook and the line. `said` is the message the guest threw with, for
 * the PC's own page alone (REPORTS-26): never a record's.
 */
export class PluginFault extends Error {
    constructor(
        message: string,
        readonly kind: PluginFaultKind,
        readonly detail: { hook?: HostHook; line?: number } = {},
        readonly said?: string,
    ) {
        super(message);
    }
}

/** A call refused because the guest broke a limit earlier: that failure was already recorded. */
export class SwitchedOffError extends Error {}

/** What switched a guest off. */
export interface SwitchOff {
    /** the first limit it broke */
    kind: PluginFaultKind;
    /** when the call that broke it ended, by the guest's clock */
    at: number;
    /** how long that call worked: what other programs took of the PC meanwhile isn't in it */
    ranMs: number;
}

/* the kinds that leave a runtime unsafe to call again */
const DISABLING_KINDS: ReadonlySet<PluginFaultKind> = new Set([
    'over-time',
    'over-memory',
    'stack-overflow',
]);

/* QuickJS's own InternalError messages for its limits */
const ENGINE_LIMITS: Readonly<Record<string, PluginFaultKind>> = {
    'out of memory': 'over-memory',
    'stack overflow': 'stack-overflow',
};

/* the kind an engine message names; only the table's own keys (a guest can make the engine's
 * error with any message, `toString` included) */
const engineLimit = (message: string | null): PluginFaultKind | undefined =>
    message !== null && Object.hasOwn(ENGINE_LIMITS, message) ? ENGINE_LIMITS[message] : undefined;

/* a QuickJS frame: `    at decode (mabelguide-n64/live.js:142)`; the file and line in the last
 * parentheses, which the function name (the guest's to choose) can't close */
const FRAME_AT_END = /\(([^()\n]*)\)\s*$/;

export class QuickJsGuest {
    private readonly context: QuickJSContext;
    /* whether the guest's code may run now: `within` set its limits */
    private isWithin = false;
    private isLoading = false;
    private readonly runtime: QuickJSRuntime;
    private readonly api: QuickJSHandle;
    private disabled: string | null = null;
    /* a limit a host function enforces (not the time budget), broken during a call */
    private hostLimit: string | null = null;
    /* when the guest call running now must end, by `now` */
    private deadline = 0;
    private readonly now: () => number;
    /* this thread's own work so far */
    private readonly worked: () => number;
    /* what this call saw: the interrupt fired, a hook threw, the guest was switched off */
    private interruptFired = false;
    private refusedHook: string | null = null;
    private disabledKind: PluginFaultKind | null = null;
    private lateFault: PluginFault | null = null;
    private off: SwitchOff | null = null;
    /* the engine's InternalError.prototype and Object.getPrototypeOf, taken before guest code
     * runs, so a thrown error is told to be the engine's by identity, not by its name */
    private readonly engineError: { proto: QuickJSHandle; getPrototypeOf: QuickJSHandle };
    private readonly codeLines: number;
    private readonly growth: GuestGrowth;
    /* runaway guest recursion exhausts the host's stack mid-call and leaves the runtime holding
     * objects it can't account for: freeing it then aborts the whole QuickJS module */
    private corrupted = false;

    constructor(
        private readonly quickJs: QuickJSWASMModule,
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
            /** every call is ended from outside past its time, as a load is: live code's, which runs on the
             * daemon's thread */
            watchCalls?: boolean;
            /** the clock the budgets are kept by (milliseconds, monotonic by default); a test passes its
             * own, and then no load is watched from outside: the watchdog knows only real time */
            now?: () => number;
            /** this thread's work by that clock; without one, a test's clock counts both */
            worked?: () => number;
        },
    ) {
        if (engineStopped(quickJs))
            throw new PluginFault(`${opts.name}: ${ENGINE_STOPPED}`, 'over-time');
        this.now = opts.now ?? monotonicMs;
        this.worked = opts.worked ?? opts.now ?? workedMs;
        this.growth = new GuestGrowth(quickJs.getWasmMemory(), opts.limits.memoryBytes);
        this.runtime = quickJs.newRuntime();
        this.runtime.setMemoryLimit(opts.limits.memoryBytes);
        this.runtime.setMaxStackSize(opts.limits.stackBytes);
        this.context = this.runtime.newContext();
        this.codeLines = opts.code.split('\n').length;
        /* the core's own words, before any of the guest's code is there to run */
        const engine = (name: string) => this.context.unwrapResult(this.context.evalCode(name));
        this.engineError = {
            proto: engine('InternalError.prototype'),
            getPrototypeOf: engine('Object.getPrototypeOf'),
        };
        try {
            this.api = this.within('loading', 'load', () => {
                for (const [global, fns] of Object.entries(opts.host)) this.install(global, fns);
                if (opts.wasm) this.installWasm(opts.wasm);
                this.evaluated(opts.code, `${opts.name}/${opts.file}`).dispose();
                return this.exposed();
            });
        } catch (e) {
            /* a runtime left halfway can't be freed (see `corrupted`) */
            if (!engineStopped(quickJs) && !isHostStack(e)) {
                this.disposeEngineError();
                this.context.dispose();
                this.runtime.dispose();
            }
            throw e;
        }
    }

    /** The engine's view of the guest. Reading a value of the guest's can run the guest's code (a getter,
     * a `valueOf`, a proxy), so there is none outside `within`, which holds its time and its memory. */
    get vm(): QuickJSContext {
        guard(
            this.isWithin,
            () => `${this.opts.name}: its values are read only within a call of it`,
        );
        return this.context;
    }

    /* The one door to the guest: `run` may run its code, for the budget's time and no longer. */
    private within<T>(what: string, budget: CallBudget, run: () => T): T {
        const isLoad = budget === 'load';
        const time = this.timeOf(budget);
        const isWatched = isLoad || this.opts.watchCalls === true;
        const timed = isWatched ? () => this.watched(what, time, run) : run;
        this.isWithin = true;
        this.isLoading = isLoad;
        try {
            return this.withBudget(time, timed);
        } finally {
            this.isWithin = false;
            this.isLoading = false;
        }
    }

    private evaluated(code: string, file: string): QuickJSHandle {
        const result = this.vm.evalCode(code, file);
        if (result.error) throw this.guestError('loading', result.error);
        return result.value;
    }

    /* What the file left on its global. Asked by name, as a script: a getter that fails is then a fault
     * like any other. */
    private exposed(): QuickJSHandle {
        const { name, file, apiGlobal } = this.opts;
        const api = this.evaluated(`globalThis.${apiGlobal}`, 'core');
        if (this.vm.typeof(api) === 'object') return api;
        api.dispose();
        throw new Error(`${name}: its ${file} didn't expose itself to the core`);
    }

    /** Calls a guest function within the budget; its JSON-able result, dumped to the host. A
     * failure throws a `PluginFault`; a call after the guest was switched off, `SwitchedOffError`.
     * `budget` is `'load'` for a call that belongs to the load (`describe`): it has the load's time,
     * and is stopped from outside past it. */
    call(
        fn: string,
        args: ReadonlyArray<string | number>,
        budget: CallBudget = this.opts.limits.callMs,
    ): unknown {
        this.refuseIfOff();
        this.interruptFired = false;
        this.refusedHook = null;
        this.disabledKind = null;
        this.lateFault = null;
        const before = this.worked();
        let result: unknown;
        try {
            result = this.within(fn, budget, () => this.callGuest(fn, args));
        } catch (e) {
            const caught = e instanceof PluginFault ? e : this.hostFault(e);
            const slow = this.slowCall(fn, this.worked() - before, budget);
            /* a call that ran past what it is allowed is over time however it ended, unless it
             * broke another limit the host saw first (REPORTS-10) */
            const fault =
                slow !== null &&
                !DISABLING_KINDS.has(caught.kind) &&
                caught.kind !== 'over-read-budget'
                    ? new PluginFault(
                          `${caught.message}; ${slow}`,
                          'over-time',
                          caught.detail,
                          caught.said,
                      )
                    : caught;
            if (DISABLING_KINDS.has(fault.kind) && !this.disabled)
                this.disable(fault.message, fault.kind);
            /* the thrown fault is this call's: what switched the guest off is in it */
            this.lateFault = null;
            this.callEnded(before);
            throw fault;
        }
        const slow = this.slowCall(fn, this.worked() - before, budget);
        if (slow !== null && !this.disabled) this.disable(slow, 'over-time');
        this.callEnded(before);
        return result;
    }

    private refuseIfOff(): void {
        /* another file of the plugin was stopped in this engine */
        if (engineStopped(this.quickJs)) this.disable(ENGINE_STOPPED, 'over-time');
        if (this.disabled)
            throw new SwitchedOffError(`${this.opts.name} is switched off: ${this.disabled}`);
    }

    /* a limit broken during a call leaves the call running: what it held is known at its end */
    private callEnded(before: number): void {
        if (!this.off) return;
        this.off = { ...this.off, at: this.now(), ranMs: this.worked() - before };
    }

    /* why a call that worked for more than it is allowed was slow, or null: a poll comes again and again, so nothing
     * past its time is let pass (REPORTS-65); the others may run to twice theirs */
    private slowCall(fn: string, ms: number, budget: CallBudget): string | null {
        const { workMs } = this.timeOf(budget);
        const allowedMs = typeof budget === 'object' ? workMs : workMs * 2;
        return ms > allowedMs ? `${fn} took ${ms} ms of work (budget ${workMs} ms)` : null;
    }

    /**
     * The fault of the last call when it returned but switched the guest off on the way (it ran
     * slow, its WebAssembly was stopped, it broke a hook's limit and caught the error): taken
     * once, so the caller records it once.
     */
    takeLateFault(): PluginFault | null {
        const late = this.lateFault;
        this.lateFault = null;
        return late;
    }

    /** whether it broke a limit and refuses every call from now on */
    get switchedOff(): boolean {
        return this.disabled !== null;
    }

    /** what switched it off, or null while it runs */
    get switchedOffFor(): SwitchOff | null {
        return this.off;
    }

    dispose(): void {
        /* not freed and not kept: the whole engine goes once nothing refers to it */
        if (engineStopped(this.quickJs)) return;
        /* never freed (see `corrupted`), and nothing keeps it: the library frees no runtime by itself,
         * so its memory goes with its engine, once nothing refers to that */
        if (this.corrupted) return;
        if (this.api.alive) this.api.dispose();
        this.disposeEngineError();
        this.context.dispose();
        this.runtime.dispose();
    }

    /** Switches the guest off for a limit a host function enforces; the error to throw at it. */
    breakLimit(reason: string): Error {
        this.hostLimit ??= reason;
        if (!this.disabled) this.disable(reason, 'over-read-budget');
        return new Error(reason);
    }

    /** whether a host function's limit (`breakLimit`) switched it off */
    get hostLimitBroken(): boolean {
        return this.hostLimit !== null;
    }

    private disable(reason: string, kind: PluginFaultKind): void {
        /* the first limit broken is the one it is off for */
        if (this.disabled !== null) return;
        this.disabled = reason;
        this.disabledKind = kind;
        this.off = { kind, at: this.now(), ranMs: 0 };
        this.lateFault = new PluginFault(reason, kind);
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

    private installWasm(setup: WasmSetup): void {
        const wasm = new WasmInstances(setup, reason => this.disable(reason, 'over-time'));
        const leftMs = () => {
            guard(
                !this.isLoading,
                'a WebAssembly module is not called while its plugin loads: call it in the work that needs it',
            );
            return this.deadline - this.now();
        };
        this.install('__gsWasm', guestWasm(this.vm, wasm, leftMs));
    }

    /* what a load or a call has. Both are counted in the thread's own work, so a PC that other programs keep busy
     * stops no good plugin; the clock on the wall ends what hangs (PLUGINLOAD-34, REPORTS-63) */
    private timeOf(budget: CallBudget): CallTime {
        const { loadMs, loadWallMs, callWallMs } = this.opts.limits;
        if (budget === 'load') return { workMs: loadMs, wallMs: loadWallMs };
        if (typeof budget !== 'number') return budget;
        return { workMs: budget, wallMs: Math.max(budget, callWallMs) };
    }

    private isOver(workMs: number, wallMs: number): () => boolean {
        const isOneClock = this.worked === this.now;
        const deadline = this.now() + (isOneClock ? Math.min(workMs, wallMs) : wallMs);
        this.deadline = deadline;
        /* read once a look: `validate` counts a load's looks by its clock's readings (TEMPLATE-34) */
        if (isOneClock) return () => this.now() > deadline;
        const worked = this.worked() + workMs;
        return () => this.worked() > worked || this.now() > deadline;
    }

    private withBudget<T>({ workMs, wallMs }: CallTime, run: () => T): T {
        const isOver = this.isOver(workMs, wallMs);
        this.runtime.setInterruptHandler(() => {
            if (!isOver()) return false;
            this.interruptFired = true;
            return true;
        });
        try {
            return this.growth.during(run);
        } finally {
            if (!engineStopped(this.quickJs)) this.runtime.removeInterruptHandler();
        }
    }

    /* `run`, a load or a watched call, ended from outside once it is past its time and the grace. Inside
     * `growth.during`: code stopped this way runs no `finally` of its own. */
    private watched<T>(what: string, time: CallTime, run: () => T): T {
        if (this.opts.now) return run();
        /* the words of a call the engine interrupted */
        const stopped = () =>
            new PluginFault(`${this.opts.name}: ${what}: interrupted`, 'over-time');
        return watched(this.quickJs, time, run, stopped);
    }

    private guestError(what: string, error: QuickJSHandle): PluginFault {
        const engineMessage = this.engineErrorMessage(error);
        const dumped: unknown = this.vm.dump(error);
        error.dispose();
        /* with no room left the engine can't make its own error, and throws null */
        const isFull = dumped === null && this.growth.wasRefused;
        const { message, stack, words } = thrownParts(isFull ? 'out of memory' : dumped);
        const line = this.topFrameLine(stack);
        const text = `${this.opts.name}: ${what}: ${message}`;
        /* a limit the host enforced first, then its interrupt (REPORTS-10) */
        const kind: PluginFaultKind =
            this.disabledKind ??
            (this.interruptFired ? 'over-time' : undefined) ??
            engineLimit(engineMessage) ??
            (isFull ? 'over-memory' : undefined) ??
            (this.refusedHook === null ? 'threw' : 'refused-hook-call');
        return new PluginFault(
            text,
            kind,
            {
                /* the hook's name is the core's own (install's global and key), so a name outside
                 * the list is a core bug, said loud */
                ...(kind === 'refused-hook-call'
                    ? { hook: HostHookSchema.parse(this.refusedHook) }
                    : {}),
                ...(line === undefined ? {} : { line }),
            },
            /* only a plain throw is the plugin's own text: an interrupt's, an engine limit's or
             * a refused hook's message is the engine's or the core's (REPORTS-26) */
            kind === 'threw' ? words : undefined,
        );
    }

    /* The message of an error the engine made (its prototype is the engine's InternalError's),
     * else null. A guest can forge one, and gets itself labelled and switched off, as it could by
     * really running out of memory. */
    private engineErrorMessage(error: QuickJSHandle): string | null {
        const vm = this.vm;
        if (vm.typeof(error) !== 'object') return null;
        const proto = vm.callFunction(this.engineError.getPrototypeOf, vm.undefined, error);
        if (proto.error) {
            proto.error.dispose();
            return null;
        }
        const engine = vm.sameValue(proto.value, this.engineError.proto);
        proto.value.dispose();
        if (!engine) return null;
        const message = vm.getProp(error, 'message');
        const text = vm.typeof(message) === 'string' ? vm.getString(message) : null;
        message.dispose();
        return text;
    }

    /* The line of the stack's first frame, only when that frame is in this guest's own file and
     * the line is within it (REPORTS-08); nothing else of the stack is kept. */
    private topFrameLine(stack: unknown): number | undefined {
        if (typeof stack !== 'string') return undefined;
        const first = stack.split('\n', 1)[0] ?? '';
        const at = FRAME_AT_END.exec(first)?.[1];
        const prefix = `${this.opts.name}/${this.opts.file}:`;
        if (!/^\s*at /.test(first) || !at?.startsWith(prefix)) return undefined;
        const digits = at.slice(prefix.length);
        if (!/^[1-9]\d{0,8}$/.test(digits)) return undefined;
        const line = Number(digits);
        return line <= this.codeLines && line <= MAX_PLUGIN_LINE ? line : undefined;
    }

    /* An exception the host raised during a guest call (not the guest's own): runaway recursion
     * exhausting the host's stack, or the engine failing. It happened serving the plugin's call,
     * so it is the plugin's fault (REPORTS-11). */
    private hostFault(e: unknown): PluginFault {
        const message = `${this.opts.name}: ${errorText(e)}`;
        const hostStack = isHostStack(e);
        if (hostStack) this.corrupted = true;
        if (this.disabledKind) return new PluginFault(message, this.disabledKind);
        if (this.interruptFired) return new PluginFault(message, 'over-time');
        return new PluginFault(message, hostStack ? 'stack-overflow' : 'threw');
    }

    private disposeEngineError(): void {
        if (this.engineError.proto.alive) this.engineError.proto.dispose();
        if (this.engineError.getPrototypeOf.alive) this.engineError.getPrototypeOf.dispose();
    }

    private install(global: string, fns: Record<string, HostFunction>): void {
        const vm = this.vm;
        const host = vm.newObject();
        for (const [name, impl] of Object.entries(fns)) {
            /* a hook that throws marks the call's failure as a refused hook call, whatever its
             * error says (REPORTS-11) */
            const fn = vm.newFunction(name, (...args) => {
                try {
                    return impl(...args);
                } catch (e) {
                    /* the host's own stack ran out serving it: the guest recursed through the
                     * hook, so the runtime is unsafe and the fault is its stack (REPORTS-10) */
                    if (isHostStack(e)) {
                        this.corrupted = true;
                        if (!this.disabled)
                            this.disable(`${this.opts.name}: ${e.message}`, 'stack-overflow');
                    }
                    this.refusedHook ??= `${global}.${name}`;
                    throw e;
                }
            });
            vm.setProp(host, name, fn);
            fn.dispose();
        }
        vm.setProp(vm.global, global, host);
        host.dispose();
    }
}
