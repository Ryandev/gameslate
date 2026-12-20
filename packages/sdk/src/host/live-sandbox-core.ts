import type { QuickJSHandle, QuickJSWASMModule } from 'quickjs-emscripten-core';
import { z } from 'zod';
import {
    SignatureSchema,
    GameStateSchema,
    findInventoryContradiction,
    PackViewsSchema,
    SandboxDescriptionSchema,
    STATE_LIMITS,
    schemaPathShape,
    type PluginFaultKind,
    type GamePack,
    type GameState,
    type MissionLabels,
    type PackViewContext,
    type PackViews,
    type SandboxDescription,
    type SandboxMemoryInfo,
    type SandboxSource,
} from '../index.js';
import {
    UNREAD_POSITION_LOG,
    type GameMemory,
    type GamePlugin,
    type PluginModule,
    type PluginSession,
} from '../plugin/index.js';
import {
    errorText,
    monotonicMs,
    PluginFault,
    QuickJsGuest,
    type HostFunction,
} from './quickjs-guest-core.js';
import { ReadBudget } from './read-budget.js';
import { parseOutput, problemOf, type ProblemContext, type OnProblem } from './sandbox-problems.js';
import type { WasmFile } from './wasm-core.js';
import { guard } from '../guard.js';

/*
 * The live sandbox (docs/plugin-architecture.md § The sandbox): each plugin's live code (packs and
 * memory sources) in its own QuickJS runtime. Its only capabilities are memory reads, for games
 * the core has already attached to, and whatever comes back (states, views, its description) is
 * validated before the core uses it.
 *
 * Calls run on the daemon's thread: a poll costs well under a millisecond (the spike measured
 * 0.26 ms) and the budget bounds the worst case. A plugin that breaks a limit is switched off; the
 * next game session it's asked for gets it a fresh runtime, a few times an hour at most. One
 * stalled poll on a loaded machine (seen 2026-11-30, with an emulator at 270% CPU) then costs a
 * session, not live reading for the rest of the day, and a runaway plugin still stalls the
 * daemon only a few times an hour.
 */

/* fresh runtimes after a plugin broke a limit, per plugin, within RESTART_WINDOW_MS */
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 60 * 60 * 1000;

export const SANDBOX_LIMITS = {
    /* the real plugins use about 3.5 MB after loading */
    memoryBytes: 32 * 1024 * 1024,
    stackBytes: 1024 * 1024,
    loadMs: 3000,
    callMs: 250,
    /** the largest single memory read a plugin may ask for */
    maxReadBytes: 16 * 1024 * 1024,
    /** memory a plugin may read in any READ_WINDOW_MS, over all its sessions. The heaviest real
     * reader, idtech1's thinker walk, reads about 280 bytes a thinker: about 0.6 MB a poll on
     * the busiest Freedoom map, 2.3 MB at its 8,192-thinker cap, so 11.5 MB/s at 5 polls a
     * second; the console plugins read a few KB of RAM a poll (2026-12-13) */
    readBytesPerSecond: 64 * 1024 * 1024,
    /** each WebAssembly module's memory (live code's modules import nothing else) */
    wasmMemoryBytes: 16 * 1024 * 1024,
} as const;

/* the window the read budget is counted in */
const READ_WINDOW_MS = 1000;

/* a flag that carries its value (`--config=/home/user/x.cfg`): the flag kept, the value a path */
const FLAG_WITH_VALUE = /^(-[^=]*=)(.*)$/s;

/* an argument's last path segment: trailing separators dropped, then everything to the last one */
const lastSegment = (path: string): string => path.replace(/[\\/]+$/, '').replace(/^.*[\\/]/s, '');

/*
 * The guest sees only each argument's last path segment (a flag's `=` value likewise): idtech1,
 * the one plugin that reads the command line, wants the WAD names after `-iwad` and `-file`, and
 * a full path carries the player's home folder and user name (security audit M2). A plugin that
 * reads a native process's memory can still find argv on its stack: this keeps the path out of
 * what every plugin is handed, it isn't a wall.
 */
export const commandLineForGuest = (args: readonly string[]): string[] =>
    args.map(arg =>
        FLAG_WITH_VALUE.test(arg)
            ? arg.replace(
                  FLAG_WITH_VALUE,
                  (_arg, flag: string, value: string) => flag + lastSegment(value),
              )
            : lastSegment(arg),
    );

/* a poll's player position, before the schema: its coordinates as the JSON gave them */
const RawPositionSchema = z.object({ position: z.record(z.string(), z.unknown()) }).passthrough();
const COORDINATES = ['x', 'y', 'z', 'headingDeg'] as const;

/**
 * MAP-11: a player position whose coordinate came through JSON as null (a NaN read while the game
 * loads, or an Infinity: JSON makes both null) is no position, and the rest of the reading is
 * kept. A plugin built with sdk 0.4.5 already sends it as no position (its guest,
 * `unreadPositionToNone`); this catches one built with an older sdk. Anything else still meets
 * the schema: an actor's null coordinate refuses the reading.
 */
function nullPositionToNone(raw: unknown): { state: unknown; unread: boolean } {
    const parsed = RawPositionSchema.safeParse(raw);
    if (!parsed.success) return { state: raw, unread: false };
    const { position } = parsed.data;
    if (!COORDINATES.some(k => position[k] === null)) return { state: raw, unread: false };
    return { state: { ...parsed.data, position: null }, unread: true };
}

/* the daemon always passes a context; a caller without one (a test) means no labels */
const labelsOf = (context: PackViewContext | undefined): MissionLabels =>
    context?.missionLabels ?? {};

/** One plugin's live code in its own runtime. */
export class PluginSandbox {
    private guest: QuickJsGuest;
    private readonly restarts: number[] = [];
    private readonly log: (line: string) => void;
    private readonly now: () => number;
    private readonly wasm: readonly WasmFile[];
    private readonly memories = new Map<number, GameMemory>();
    private readonly sessionGames = new Map<
        number,
        { gameId: string; buildId: string | null; lastLog: string | null }
    >();
    private readonly onProblem: OnProblem;
    private nextHandle = 1;
    private readBudget = PluginSandbox.newReadBudget();
    /* each state's views, so a pack's three view accessors cost one call */
    private readonly viewsCache = new WeakMap<GameState, { labels: string; views: PackViews }>();

    constructor(
        private readonly quickJs: QuickJSWASMModule,
        private readonly code: string,
        private readonly name: string,
        opts: {
            log: (line: string) => void;
            now?: () => number;
            wasm?: readonly WasmFile[];
            /** each failure of the plugin's code, as a problem record (docs/specs/reports.md),
             * and what the plugin's own error said when it threw, for the PC's page alone
             * (REPORTS-26): never put in the record; and the call it failed in, since a failed
             * `poll` stops the game's reading (REPORTS-25) */
            onProblem?: OnProblem;
        },
    ) {
        this.log = opts.log;
        this.onProblem = opts.onProblem ?? (() => undefined);
        this.now = opts.now ?? monotonicMs;
        this.wasm = opts.wasm ?? [];
        this.guest = this.newGuest();
    }

    private newGuest(): QuickJsGuest {
        const { quickJs, code, name, log } = this;
        return new QuickJsGuest(quickJs, {
            name,
            code,
            file: 'live.js',
            limits: SANDBOX_LIMITS,
            apiGlobal: '__gs',
            host: { __gsHost: this.memoryCapabilities() },
            wasm: {
                modules: this.wasm,
                functions: () => ({}),
                maxMemoryBytes: SANDBOX_LIMITS.wasmMemoryBytes,
                maxReadBytes: SANDBOX_LIMITS.maxReadBytes,
            },
            log,
            now: this.now,
        });
    }

    /* A fresh runtime for a plugin that broke a limit, unless it has used up its restarts. Its
     * old sessions die with the old runtime (they already failed every call). */
    private restartIfSwitchedOff(): void {
        if (!this.guest.switchedOff) return;
        const now = this.now();
        while (this.restarts.length && now - (this.restarts[0] ?? 0) > RESTART_WINDOW_MS)
            this.restarts.shift();
        if (this.restarts.length >= MAX_RESTARTS) return;
        this.restarts.push(now);
        this.guest.dispose();
        this.memories.clear();
        this.sessionGames.clear();
        this.readBudget = PluginSandbox.newReadBudget();
        this.guest = this.newGuest();
        this.log(`[plugins] ${this.name}: restarted after breaking a sandbox limit`);
    }

    describe(): SandboxDescription {
        const raw = this.call('describe', []);
        guard(typeof raw === 'string', `${this.name}: describe() returned no text`);
        return SandboxDescriptionSchema.parse(JSON.parse(raw));
    }

    /** The plugin as the core uses it: sources and packs whose code runs in here. */
    module(description: SandboxDescription): PluginModule {
        return {
            id: description.id,
            sources: description.sources.map(s => this.source(s)),
            packs: description.packs.map(data => this.pack(data)),
        };
    }

    dispose(): void {
        this.guest.dispose();
    }

    /* A guest call; a failure, or a limit it broke on the way, is recorded once here (a call
     * refused because the guest is already off records nothing: SwitchedOffError). */
    private call(
        fn: ProblemContext['call'],
        args: ReadonlyArray<string | number>,
        served: Omit<ProblemContext, 'call'> = {},
    ): unknown {
        const at: ProblemContext = { ...served, call: fn };
        let result: unknown;
        try {
            result = this.guest.call(fn, args);
        } catch (e) {
            if (e instanceof PluginFault) this.record(e, at);
            throw e;
        } finally {
            const late = this.guest.takeLateFault();
            if (late) this.record(late, at);
        }
        /* a host-enforced limit broken during the call voids its result, though the guest caught
         * the error (a call that merely ran slow keeps its result: QuickJsGuest.call) */
        guard(!this.guest.hostLimitBroken, `${this.name} broke a sandbox limit`);
        return result;
    }

    /* A failure the host found in what the guest returned: recorded, and the error to throw. */
    private fault(
        kind: PluginFaultKind,
        message: string,
        at: ProblemContext,
        path?: string,
    ): PluginFault {
        const fault = new PluginFault(message, kind);
        this.record(fault, at, path);
        return fault;
    }

    private record(fault: PluginFault, at: ProblemContext, path?: string): void {
        this.onProblem(problemOf(fault, at, path), fault.said, at.call);
    }

    private source(s: SandboxSource): GamePlugin {
        return {
            gameId: s.gameId,
            stateSchemaVersion: s.stateSchemaVersion,
            capabilities: s.capabilities,
            supportedBuildIds: new Map(s.supportedBuildIds),
            executableHints: s.executableHints,
            ...(s.wrapperMayOmit ? { wrapperMayOmit: s.wrapperMayOmit } : {}),
            ...(s.unsupportedExecutables
                ? { unsupportedExecutables: s.unsupportedExecutables }
                : {}),
            createSession: memory => this.createSession(s.gameId, memory),
        };
    }

    private pack(data: SandboxDescription['packs'][number]): GamePack {
        const views = (state: GameState, labels: MissionLabels) =>
            this.views(data.id, state, labels);
        return {
            ...data,
            describeState: (state, context) => views(state, labelsOf(context)).facts,
            ui: {
                statusStrip: (state, context) => views(state, labelsOf(context)).statusStrip,
                timelines: (state, context) => views(state, labelsOf(context)).timelines,
            },
        };
    }

    private createSession(gameId: string, memory: GameMemory): PluginSession | null {
        this.restartIfSwitchedOff();
        const handle = this.nextHandle++;
        this.memories.set(handle, memory);
        this.sessionGames.set(handle, { gameId, buildId: memory.buildId, lastLog: null });
        const info: SandboxMemoryInfo = {
            buildId: memory.buildId,
            commandLine: commandLineForGuest(memory.commandLine),
            moduleBase: memory.moduleBase.toString(),
        };
        let started = false;
        try {
            started =
                this.call('createSession', [gameId, handle, JSON.stringify(info)], {
                    gameId,
                    buildId: memory.buildId,
                }) === true;
        } catch (e) {
            /* Recovered: logged, and `started` stays false, so the session is dropped just below. */
            this.log(`[plugins] ${this.name}: ${gameId} session failed to start: ${errorText(e)}`);
        }
        if (!started) {
            this.memories.delete(handle);
            this.sessionGames.delete(handle);
            return null;
        }
        let lastProblem: string | null = null;
        const report = (problem: string) => {
            if (problem !== lastProblem) this.log(`[plugins] ${this.name}: ${gameId}: ${problem}`);
            lastProblem = problem;
        };
        return {
            poll: () => {
                try {
                    const state = this.poll(handle);
                    lastProblem = null;
                    return state;
                } catch (e) {
                    /* Recovered: the problem is reported, and this poll has no state (null). */
                    report(errorText(e));
                    return null;
                }
            },
            close: () => {
                try {
                    this.call('closeSession', [handle], { gameId, buildId: memory.buildId });
                } catch (e) {
                    /* Recovered: reported; the session's handles are released in the finally either way. */
                    report(`close failed: ${errorText(e)}`);
                } finally {
                    this.memories.delete(handle);
                    this.sessionGames.delete(handle);
                }
            },
        };
    }

    /** One poll's state, checked against the schema (a plugin can't hand the UI anything else). */
    private poll(handle: number): GameState | null {
        const meta = this.sessionGames.get(handle);
        const at: ProblemContext = { call: 'poll', gameId: meta?.gameId, buildId: meta?.buildId };
        const raw = this.call('poll', [handle], at);
        if (raw === null) return null;
        if (typeof raw !== 'string')
            throw this.fault('unparseable-output', 'poll returned no state text', at);
        if (raw.length > STATE_LIMITS.stateJsonChars) {
            throw this.fault(
                'oversized-output',
                `invalid state (${raw.length} characters of JSON, over the limit of ${STATE_LIMITS.stateJsonChars})`,
                at,
            );
        }
        const json = parseOutput(raw);
        if (!json.ok)
            throw this.fault('unparseable-output', 'poll returned text that is not JSON', at);
        const { state, unread } = nullPositionToNone(json.value);
        /* through the plugin's log and its dedupe, as the guest says it */
        if (unread) this.sessionLog(handle, UNREAD_POSITION_LOG);
        const parsed = GameStateSchema.safeParse(state);
        if (!parsed.success) {
            const issue = parsed.error.issues[0];
            throw this.fault(
                'invalid-state',
                `invalid state (${issue?.path.join('.')}: ${issue?.message})`,
                at,
                issue ? schemaPathShape(GameStateSchema, issue.path) : undefined,
            );
        }
        const contradiction = findInventoryContradiction(parsed.data);
        if (contradiction)
            throw this.fault('invalid-state', `invalid state (${contradiction})`, at);
        return parsed.data;
    }

    /* a session's log line, dropped when it's the same as the session's last */
    private sessionLog(handle: number, line: string): void {
        const meta = this.sessionGames.get(handle);
        if (!meta || !line || line === meta.lastLog) return;
        meta.lastLog = line;
        this.log(`[plugins] ${this.name}: ${meta.gameId}: ${line}`);
        this.memories.get(handle)?.log?.(line);
    }

    private views(gameId: string, state: GameState, missionLabels: MissionLabels): PackViews {
        const labels = JSON.stringify(missionLabels);
        const cached = this.viewsCache.get(state);
        if (cached?.labels === labels) return cached.views;
        const at: ProblemContext = { call: 'views', gameId };
        const raw = this.call('views', [gameId, JSON.stringify(state), labels], at);
        if (typeof raw !== 'string')
            throw this.fault('unparseable-output', `${this.name}: views returned no text`, at);
        if (raw.length > STATE_LIMITS.viewsJsonChars) {
            throw this.fault(
                'oversized-output',
                `${this.name}: views of ${raw.length} characters of JSON, over the limit of ${STATE_LIMITS.viewsJsonChars}`,
                at,
            );
        }
        const json = parseOutput(raw);
        if (!json.ok)
            throw this.fault('unparseable-output', `${this.name}: views that are not JSON`, at);
        const parsed = PackViewsSchema.safeParse(json.value);
        if (!parsed.success) {
            const issue = parsed.error.issues[0];
            throw this.fault(
                'invalid-views',
                `${this.name}: invalid views (${issue?.path.join('.')}: ${issue?.message})`,
                at,
                issue ? schemaPathShape(PackViewsSchema, issue.path) : undefined,
            );
        }
        const views = parsed.data;
        this.viewsCache.set(state, { labels, views });
        return views;
    }

    private memory(handle: QuickJSHandle): GameMemory {
        const memory = this.memories.get(this.guest.vm.getNumber(handle));
        guard(memory, 'no such memory handle');
        return memory;
    }

    private static newReadBudget(): ReadBudget {
        return new ReadBudget(SANDBOX_LIMITS.readBytesPerSecond, READ_WINDOW_MS);
    }

    /* A plugin that reads past its budget is switched off, even if it catches the error: a
     * runaway or a memory-copying plugin, not a slow game, reads 64 MB a second. */
    private spendReadBudget(byteLength: number): void {
        const over = this.readBudget.spend(this.now(), byteLength);
        if (over !== null) {
            throw this.guest.breakLimit(
                `read ${over} bytes of game memory within ${READ_WINDOW_MS} ms (budget ${this.readBudget.limitBytes})`,
            );
        }
    }

    /** `__gsHost`: the plugin's only capabilities, memory reads on the games it was given. */
    private memoryCapabilities(): Record<string, HostFunction> {
        const vm = () => this.guest.vm;
        return {
            read: (handle, address, length) => {
                const memory = this.memory(handle);
                const byteLength = vm().getNumber(length);
                if (!Number.isInteger(byteLength) || byteLength <= 0) return vm().undefined;
                guard(
                    byteLength <= SANDBOX_LIMITS.maxReadBytes,
                    () => `a read of ${byteLength} bytes is over the limit`,
                );
                this.spendReadBudget(byteLength);
                const bytes = memory.read(BigInt(vm().getString(address)), byteLength);
                /* a copy of just the view: `data` may be a Node Buffer, whose `slice()` shares
                 * memory, so its `.buffer` was the whole 8 KB allocation pool and the guest read
                 * the pool's first bytes (every PlayStation game read as booting, 2026-12-12) */
                return bytes
                    ? vm().newArrayBuffer(new Uint8Array(bytes.data).buffer)
                    : vm().undefined;
            },
            isValidRange: (handle, address, length) =>
                this.memory(handle).isValidRange(
                    BigInt(vm().getString(address)),
                    vm().getNumber(length),
                )
                    ? vm().true
                    : vm().false,
            resolveSymbol: (handle, name) => {
                const at = this.memory(handle).resolveSymbol(vm().getString(name));
                return at === null ? vm().null : vm().newString(at.toString());
            },
            refreshMappings: handle => {
                this.memory(handle).refreshMappings();
            },
            /* the guest's signature is untrusted: parsed here, before the core scans anything */
            scan: (handle, signature) => {
                const memory = this.memory(handle);
                guard(memory.scan !== undefined, 'signature scans are not available for this game');
                const sig = SignatureSchema.parse(JSON.parse(vm().getString(signature)));
                const at = memory.scan(sig);
                return at === null ? vm().null : vm().newString(at.toString());
            },
            log: (handle, message) => {
                const clean = vm()
                    .getString(message)
                    .replace(/[\r\n]+/g, ' ')
                    .slice(0, 500);
                this.sessionLog(vm().getNumber(handle), clean);
            },
        };
    }
}
