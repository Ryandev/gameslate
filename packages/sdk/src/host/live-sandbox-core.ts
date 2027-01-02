import type { QuickJSHandle, QuickJSWASMModule } from 'quickjs-emscripten-core';
import {
    MONO_LIMITS,
    STATE_LIMITS,
    type PluginFaultKind,
    type GamePack,
    type GameState,
    type LocationNames,
    type MissionLabels,
    type PackViewContext,
    type PackViews,
    type SandboxDescription,
    type SandboxMemoryInfo,
    type SourceFacts,
} from '../index.js';
import {
    UNREAD_POSITION_LOG,
    type GameMemory,
    type GamePlugin,
    type PluginModule,
    type PluginSession,
    type SwitchedOff,
} from '../plugin/index.js';
import { checkedState } from './checked-state.js';
import { factsOf, parseDescribed } from './described-text.js';
import { commandLineForGuest } from './guest-command-line.js';
import { logLine } from './log-line.js';
import { nullPositionToNone } from './null-position.js';
import {
    errorText,
    monotonicMs,
    PluginFault,
    QuickJsGuest,
    type CallBudget,
    type HostFunction,
} from './quickjs-guest-core.js';
import { NO_MODULES } from './no-modules.js';
import { engineStopped } from './load-watch.js';
import { PluginLimits, READ_WINDOW_MS } from './plugin-limits.js';
import { failedLoadOff } from './restart-budget.js';
import { SANDBOX_LIMITS } from './sandbox-limits.js';
import { memoryCapabilities } from './sandbox-memory.js';
import { parseOutput, problemOf, type ProblemContext, type OnProblem } from './sandbox-problems.js';
import { viewsFrom } from './views-output.js';
import { guard } from '../guard.js';

/*
 * The live sandbox (docs/plugin-architecture.md § The sandbox): each plugin's live code (packs and
 * memory sources) in its own QuickJS runtime. Its only capabilities are memory reads, for games
 * the core has already attached to, and whatever comes back (states, views, its description) is
 * validated before the core uses it.
 *
 * Calls run on the daemon's thread: a poll costs well under a millisecond (the spike measured
 * 0.26 ms) and the budget bounds the worst case. A plugin that breaks a limit is switched off; the
 * next game session it's asked for gets it a fresh runtime, when `RestartBudget` allows one. The
 * readers ask for that session themselves (`sessionOn` in the sources package reads
 * `switchedOff`), so one stalled poll on a loaded machine (seen 2026-11-30, with an emulator at
 * 270% CPU) costs a session, not live reading until the game is relaunched, and a runaway plugin
 * still stalls the daemon only a few times an hour.
 */

/* the daemon always passes a context; a caller without one (a test) means no labels */
const labelsOf = (context: PackViewContext | undefined): MissionLabels =>
    context?.missionLabels ?? {};
const locationNamesOf = (context: PackViewContext | undefined): LocationNames =>
    context?.locationNames ?? {};

/** One plugin's live code in its own runtime. */
export class PluginSandbox {
    private guest: QuickJsGuest;
    private readonly limits: PluginLimits;
    private readonly log: (line: string) => void;
    private readonly now: () => number;
    /* given to each guest only when this sandbox was given one: on real time a load is watched */
    private readonly ownClock: { now?: () => number };
    private readonly memories = new Map<number, GameMemory>();
    private readonly sessionGames = new Map<
        number,
        {
            gameId: string;
            buildId: string | null;
            lastLog: string | null;
            /* the last said of each lookup, by its query */
            lastMono: Map<string, string | null>;
        }
    >();
    private readonly onProblem: OnProblem;
    private readonly onRestartStopped: () => void;
    private readonly callMs: number;
    private readonly game: string | undefined;
    private readonly memoryBytes: number;
    private nextHandle = 1;
    private readonly madeAt: number;
    /* each state's views, so a pack's three view accessors cost one call */
    /* a names object is serialized once: the daemon hands the same object until the manifest
     * changes, and the views call runs on every poll */
    private readonly namesJson = new WeakMap<LocationNames, string>();
    private readonly viewsCache = new WeakMap<GameState, { key: string; views: PackViews }>();

    constructor(
        private readonly quickJs: QuickJSWASMModule,
        private readonly code: string,
        private readonly name: string,
        opts: {
            log: (line: string) => void;
            now?: () => number;
            /** each failure of the plugin's code, as a problem record (docs/specs/reports.md),
             * and what the plugin's own error said when it threw, for the PC's page alone
             * (REPORTS-26): never put in the record; and the call it failed in, since a failed
             * `poll` stops the game's reading (REPORTS-25) */
            onProblem?: OnProblem;
            /** how long one call may take, where the PC's own limit isn't the right one: the demo
             * page's (DEMO-79) */
            callMs?: number;
            /** what the plugin may spend, shared by every sandbox opened for it (GAMECODE-18);
             * one of its own when none is given */
            limits?: PluginLimits;
            /** the one game of a plugin by game this sandbox serves: its manifest id is on every
             * record of a fault that no session or pack named (GAMECODE-21) */
            game?: string;
            /** its engine was stopped as it restarted, which is no call's failure and so in no record */
            onRestartStopped?: () => void;
            /** the most memory its runtime may have: a plugin's open games get 16 MB each
             * (GAMECODE-19) */
            memoryBytes?: number;
        },
    ) {
        this.log = opts.log;
        this.onProblem = opts.onProblem ?? (() => undefined);
        this.onRestartStopped = opts.onRestartStopped ?? (() => undefined);
        this.now = opts.now ?? monotonicMs;
        this.ownClock = opts.now ? { now: opts.now } : {};
        this.limits = opts.limits ?? new PluginLimits();
        this.callMs = opts.callMs ?? SANDBOX_LIMITS.callMs;
        this.game = opts.game;
        this.memoryBytes = opts.memoryBytes ?? SANDBOX_LIMITS.memoryBytes;
        this.madeAt = this.now();
        this.guest = this.newGuest();
    }

    private newGuest(): QuickJsGuest {
        const { quickJs, code, name, log } = this;
        return new QuickJsGuest(quickJs, {
            name,
            code,
            file: 'live.js',
            limits: { ...SANDBOX_LIMITS, memoryBytes: this.memoryBytes },
            apiGlobal: '__gs',
            host: { __gsHost: this.memoryCapabilities(), __gsWasm: NO_MODULES },
            log,
            watchCalls: true,
            ...this.ownClock,
        });
    }

    /* A fresh runtime for a plugin that broke a limit, when one is allowed. Its old sessions die
     * with the old runtime (they already failed every call). */
    private restartIfSwitchedOff(): void {
        /* nothing runs in a stopped engine: whoever opened this sandbox opens another (PLUGINLOAD-32) */
        if (engineStopped(this.quickJs)) return;
        const off = this.limits.switchedOffFor;
        const now = this.now();
        if (off === null) {
            /* another sandbox's restart already served this guest's breach: only the runtime is
             * renewed, and no restart is spent for it twice */
            if (this.guest.switchedOff) void this.replaceGuest(now);
            return;
        }
        if (this.limits.restarts.waitMs(off, now) > 0) return;
        /* spent before the load, which may itself run over on a busy PC */
        this.limits.restarts.spend(off, now);
        /* opened since the breach: its runtime is the fresh one */
        const isFresh = this.madeAt > off.at && !this.guest.switchedOff;
        if (!isFresh && !this.replaceGuest(now)) return;
        this.limits.clearSwitchOff();
        this.limits.renewReads();
        this.log(`[plugins] ${this.name}: restarted after breaking a sandbox limit`);
    }

    /* A fresh runtime in place of the old; false when its load failed, which switches the plugin
     * off for that. */
    private replaceGuest(startedAt: number): boolean {
        let fresh: QuickJsGuest;
        try {
            fresh = this.newGuest();
        } catch (e) {
            /* Recovered: logged; the plugin stays switched off, now for what broke the load. */
            this.limits.switchOff(failedLoadOff(e, startedAt, this.now()), true);
            this.log(`[plugins] ${this.name}: restart failed: ${logLine(errorText(e))}`);
            if (engineStopped(this.quickJs)) this.onRestartStopped();
            return false;
        }
        this.guest.dispose();
        this.guest = fresh;
        this.memories.clear();
        this.sessionGames.clear();
        return true;
    }

    /* why no session of this plugin can read now, or null when it isn't switched off. Read only: a
     * breach is told to the limits where it happens (`call`, a failed restart), so asking writes
     * nothing and an old guest's breach can't return after a restart ended it. */
    private switchedOff(): SwitchedOff | null {
        const off = this.limits.switchedOffFor;
        return off === null ? null : { retryInMs: this.limits.restarts.waitMs(off, this.now()) };
    }

    describe(): SandboxDescription {
        return this.parseDescription(this.describeText());
    }

    /** What `describe` said, as text: a reopen compares its hash with the load's (PLUGINLOAD-23). */
    describeText(): string {
        /* once, as the plugin loads, and it grows with the games in it: the load's budget (REPORTS-57) */
        const raw = this.call('describe', [], {}, 'load');
        guard(typeof raw === 'string', `${this.name}: describe() returned no text`);
        return raw;
    }

    parseDescription(text: string): SandboxDescription {
        return parseDescribed(text);
    }

    /** The plugin as the core uses it: sources and packs whose code runs in here. */
    module(description: SandboxDescription): PluginModule {
        return {
            id: description.id,
            sources: factsOf(description).map(f => this.source(f)),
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
        budget: CallBudget = this.callMs,
    ): unknown {
        const at: ProblemContext = { ...served, call: fn };
        let result: unknown;
        try {
            result = this.guest.call(fn, args, budget);
        } catch (e) {
            if (e instanceof PluginFault) this.record(e, at);
            throw e;
        } finally {
            const late = this.guest.takeLateFault();
            if (late) this.record(late, at);
            /* told to the plugin's limits at once: its other sandboxes see the breach */
            if (this.guest.switchedOffFor) this.limits.switchOff(this.guest.switchedOffFor);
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

    /* a session's reading ended by a fault outside its own polls, told as a failed poll is */
    private tellReadingStopped(guest: QuickJsGuest, gameId: string, buildId: string | null): void {
        const kind = (guest.switchedOffFor ?? this.limits.switchedOffFor)?.kind;
        guard(kind, `${this.name}: its reading of ${gameId} stopped, but it isn't switched off`);
        this.record(new PluginFault('switched off', kind), { call: 'poll', gameId, buildId });
    }

    private record(fault: PluginFault, at: ProblemContext, path?: string): void {
        const named = at.gameId === undefined && this.game !== undefined;
        const where = named ? { ...at, gameId: this.game } : at;
        this.onProblem(problemOf(fault, where, path), fault.said, at.call);
    }

    private source(facts: SourceFacts): GamePlugin {
        return {
            ...facts,
            createSession: memory => this.createSession(facts.gameId, memory),
            switchedOff: () => this.switchedOff(),
        };
    }

    private pack(data: SandboxDescription['packs'][number]): GamePack {
        const views = (state: GameState, context: PackViewContext | undefined) =>
            this.views(data.id, state, labelsOf(context), locationNamesOf(context));
        return {
            ...data,
            describeState: (state, context) => views(state, context).facts,
            ui: {
                statusStrip: (state, context) => views(state, context).statusStrip,
                timelines: (state, context) => views(state, context).timelines,
            },
        };
    }

    private createSession(gameId: string, memory: GameMemory): PluginSession | null {
        this.restartIfSwitchedOff();
        const { guest } = this;
        /* no restart allowed yet: said when it was switched off */
        if (this.limits.switchedOffFor !== null) return null;
        const handle = this.nextHandle++;
        this.memories.set(handle, memory);
        this.sessionGames.set(handle, {
            gameId,
            buildId: memory.buildId,
            lastLog: null,
            lastMono: new Map(),
        });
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
            /* Recovered: logged once, and `started` stays false, so the session is dropped just below. */
            const failure = logLine(errorText(e));
            if (this.limits.startFailures.get(gameId) !== failure)
                this.log(`[plugins] ${this.name}: ${gameId} session failed to start: ${failure}`);
            this.limits.startFailures.set(gameId, failure);
        }
        if (!started) {
            this.memories.delete(handle);
            this.sessionGames.delete(handle);
            return null;
        }
        this.limits.startFailures.delete(gameId);
        /* dead with its own runtime, which stays switched off once a fresh one replaced it */
        const replaced = () => guest !== this.guest;
        const dead = () => guest.switchedOff || this.limits.switchedOffFor !== null || replaced();
        /* a healthy runtime a restart replaced (another sandbox's breach served): no fault of this
         * session's to tell, only that it is over, so a new session opens at once */
        const replacedHealthy = () => replaced() && !guest.switchedOff;
        /* its stopped reading was told: a poll that breaks a limit tells its own fault */
        let stopTold = false;
        let lastProblem: string | null = null;
        const report = (problem: string) => {
            if (problem !== lastProblem) this.log(`[plugins] ${this.name}: ${gameId}: ${problem}`);
            lastProblem = problem;
        };
        return {
            switchedOff: () => (dead() ? (this.switchedOff() ?? { retryInMs: 0 }) : null),
            poll: () => {
                if (dead()) {
                    /* another call (the pack's views, another game) switched the plugin off */
                    if (!stopTold && !replacedHealthy())
                        this.tellReadingStopped(guest, gameId, memory.buildId);
                    stopTold = true;
                    return null;
                }
                try {
                    const state = this.poll(handle);
                    lastProblem = null;
                    /* a state that came too late is dropped: it would take the line down over a
                     * session that reads nothing more (REPORTS-53) */
                    if (state !== null && !dead()) this.limits.restarts.goodRead(this.now());
                    return dead() ? null : state;
                } catch (e) {
                    this.limits.restarts.badRead();
                    /* Recovered: the problem is reported, and this poll has no state (null). */
                    report(errorText(e));
                    return null;
                } finally {
                    stopTold = dead();
                }
            },
            close: () => {
                try {
                    /* a dead runtime, or one a restart replaced, has nothing left to close; the
                     * plugin's switch-off for another sandbox's breach leaves this guest healthy */
                    if (guest === this.guest && !guest.switchedOff)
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
        return checkedState(state, (message, path) =>
            this.fault('invalid-state', message, at, path),
        );
    }

    /* a session's log line, dropped when it's the same as the session's last */
    private sessionLog(handle: number, line: string): void {
        const meta = this.sessionGames.get(handle);
        if (!meta || !line || line === meta.lastLog) return;
        meta.lastLog = line;
        this.log(`[plugins] ${this.name}: ${meta.gameId}: ${line}`);
        this.memories.get(handle)?.log?.(line);
    }

    /* what a lookup said, once per change (MONO-14) */
    private logMono(handle: number, query: string, line: string | null): void {
        const last = this.sessionGames.get(handle)?.lastMono;
        if (!last) return;
        /* every query past those a session may ask is refused alike: one entry for them all */
        const key = last.has(query) || last.size < MONO_LIMITS.queries ? query : '';
        if (line === (last.get(key) ?? null)) return;
        last.set(key, line);
        if (line !== null) this.sessionLog(handle, line);
    }

    private views(
        gameId: string,
        state: GameState,
        missionLabels: MissionLabels,
        locationNames: LocationNames,
    ): PackViews {
        const labels = JSON.stringify(missionLabels);
        let names = this.namesJson.get(locationNames);
        if (names === undefined) {
            names = JSON.stringify(locationNames);
            this.namesJson.set(locationNames, names);
        }
        const key = `${labels}\n${names}`;
        const cached = this.viewsCache.get(state);
        if (cached?.key === key) return cached.views;
        /* a launch wrapper reads in its own process, so the daemon may open no session here:
         * the views ask for the restart themselves */
        this.restartIfSwitchedOff();
        const at: ProblemContext = { call: 'views', gameId };
        const raw = this.call('views', [gameId, JSON.stringify(state), labels, names], at);
        const views = viewsFrom(raw, (kind, message, path) =>
            this.fault(kind, `${this.name}: ${message}`, at, path),
        );
        this.viewsCache.set(state, { key, views });
        return views;
    }

    private memory(handle: QuickJSHandle): GameMemory {
        const memory = this.memories.get(this.guest.vm.getNumber(handle));
        guard(memory, 'no such memory handle');
        return memory;
    }

    /* A plugin that reads past its budget is switched off, even if it catches the error: a
     * runaway or a memory-copying plugin, not a slow game, reads 64 MB a second. */
    private spendReadBudget(byteLength: number): void {
        const over = this.limits.readBudget.spend(this.now(), byteLength);
        if (over !== null) {
            throw this.guest.breakLimit(
                `read ${over} bytes of game memory within ${READ_WINDOW_MS} ms (budget ${this.limits.readBudget.limitBytes})`,
            );
        }
    }

    private memoryCapabilities(): Record<string, HostFunction> {
        return memoryCapabilities({
            vm: () => this.guest.vm,
            memory: handle => this.memory(handle),
            spend: bytes => this.spendReadBudget(bytes),
            maxReadBytes: SANDBOX_LIMITS.maxReadBytes,
            log: (handle, line) => this.sessionLog(handle, line),
            logMono: (handle, query, line) => this.logMono(handle, query, line),
        });
    }
}
