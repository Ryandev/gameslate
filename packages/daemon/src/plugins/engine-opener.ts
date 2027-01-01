import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { guardNotNull, liveFileFor, type PluginManifest } from '@mabelguide/sdk';
import type { GameMemory, PluginModule, PluginSession, SwitchedOff } from '@mabelguide/sdk/plugin';
import {
    LIVE_ENGINE_MAX_BYTES,
    loadQuickJs,
    openPluginLive,
    PluginLimits,
    type InspectOptions,
    type PluginSandbox,
} from '@mabelguide/sdk/host';
import { monotonicMs } from '@mabelguide/sources';
import { daemonLoop, LOOP_TASK } from '../loop-watch.js';
import { collectGarbage } from './collect-garbage.js';
import type { LoadedPlugins } from './loader.js';
import type { OpenResult, PluginOpener, SessionRoute } from './plugin-opener.js';

/*
 * The opener of a daemon that gives its memory back (docs/specs/plugin-loading.md, step 2). It makes
 * an engine for each open, so the plugin's sandbox has a WebAssembly memory of its own (PLUGINLOAD-14),
 * frees it a while after its last session ends (PLUGINLOAD-11) and asks for one collection after, since
 * a closed engine's memory is only returned by a collection (PLUGINLOAD-13). A plugin is `described`
 * (no entry here), `open` or `closing` (PLUGINLOAD-01): the entry is the open sandbox.
 *
 * What a reader asks of an open plugin goes through `createSession`, which the loader routes a loaded
 * source's own `createSession` to; nothing else reaches a sandbox made here.
 */

/** How long a sandbox stays open after its last session ends, or after the last ask for it that made
 * no session. **The lead's proposal (PLUGINLOAD-11): the maintainer chooses it.** */
export const CLOSE_AFTER_MS = 30_000;

/** How long a plugin that failed to open is left alone: the 30 seconds of PLUGINLOAD-08, until that
 * is built, so a plugin that fails costs one engine in the time, not one at every look (PLUGINLOAD-21). */
export const RETRY_FAILED_OPEN_AFTER_MS = 30_000;

/** Failures of one plugin's open in a row before the player is told (PLUGINLOAD-08). */
export const FAILURES_BEFORE_NOTICE = 3;

/* a plugin's id and file: what limits and failures are kept by */
const keyOf = (manifest: PluginManifest) =>
    `${manifest.id}@${[...new Set(manifest.games.map(g => liveFileFor(manifest, g.id).sha256))].sort().join('+')}`;

export type PluginState = 'described' | 'open' | 'closing';

/** The time the opener keeps: the monotonic clock, and a timer on it (a test steps its own). */
export interface OpenClock {
    now(): number;
    /** runs `run` after `ms`; the returned call cancels it */
    after(ms: number, run: () => void): () => void;
}

const realClock: OpenClock = {
    now: monotonicMs,
    after: (ms, run) => {
        const timer = setTimeout(run, ms);
        /* a timer must never keep the daemon from stopping */
        timer.unref();
        return () => clearTimeout(timer);
    },
};

export interface EngineOpenerDeps {
    loaded: () => Pick<LoadedPlugins, 'plugins' | 'sandboxes'>;
    log: (line: string) => void;
    onProblem?: InspectOptions['onProblem'];
    /** tells the player (a notice on their screens), or takes it back with `onlyIf` the notice it
     * gave: the daemon's `reportUnsupported` */
    say?: (notice: string | null, onlyIf?: string) => void;
    /** a test counts the engines it makes, or fills them */
    makeEngine?: () => Promise<QuickJSWASMModule>;
    collect?: () => void;
    clock?: OpenClock;
}

interface Live {
    readonly sandbox: PluginSandbox;
    readonly module: PluginModule;
}

/* One open sandbox, and who still needs it. */
class Entry {
    state: 'open' | 'closing' = 'open';
    sessions = 0;
    holds = 0;
    /* calls running in it now: a close waits for them (PLUGINLOAD-12) */
    busy = 0;
    closeWanted = false;
    /* reloaded or removed: closes as soon as nothing needs it, not after the wait */
    retired = false;
    cancelTimer: (() => void) | null = null;
    live: Live | null;
    readonly finished: Promise<void>;
    finish: () => void = () => undefined;

    constructor(
        readonly manifest: PluginManifest,
        /* the load's own sandbox: a reload that replaces it replaces this one */
        readonly loadSandbox: object,
        live: Live,
        /* readers' sessions on the plugin, which outlive a reload and an entry */
        private readonly readers: () => number,
    ) {
        this.live = live;
        this.finished = new Promise<void>(resolve => {
            this.finish = resolve;
        });
    }

    get needed(): boolean {
        return this.sessions > 0 || this.holds > 0 || this.readers() > 0;
    }
}

export class EnginePluginOpener implements PluginOpener, SessionRoute {
    private readonly entries = new Map<string, Entry>();
    private readonly retiring = new Set<Entry>();
    private readonly opening = new Map<string, Promise<OpenResult>>();
    /* kept across closes, for a plugin's id and file: nothing a close does renews them (PLUGINLOAD-10, 21) */
    private readonly limits = new Map<string, PluginLimits>();
    /* by plugin id and file, as `limits` is: a good update does not wait out an old file's failure */
    private readonly failures = new Map<
        string,
        { at: number; count: number; reason: string; notice: string | null }
    >();
    /* readers' sessions by plugin id (PLUGINLOAD-12) */
    private readonly readers = new Map<string, number>();
    private readonly clock: OpenClock;
    private asked = 0;
    private collectPending = false;

    constructor(private readonly deps: EngineOpenerDeps) {
        this.clock = deps.clock ?? realClock;
    }

    /** How many times a reader or the daemon asked for a plugin to be opened (PLUGINLOAD-05). */
    get opens(): number {
        return this.asked;
    }

    stateOf(pluginId: string): PluginState {
        return this.entries.get(pluginId)?.state ?? 'described';
    }

    open(pluginId: string): Promise<OpenResult> {
        this.asked++;
        const inFlight = this.opening.get(pluginId);
        if (inFlight) return inFlight;
        const started = this.openOnce(pluginId).finally(() => this.opening.delete(pluginId));
        this.opening.set(pluginId, started);
        return started;
    }

    createSession(
        which: { pluginId: string; gameId: string },
        memory: GameMemory,
    ): PluginSession | null {
        const entry = this.entries.get(which.pluginId);
        if (!entry?.live || entry.state !== 'open') {
            /* closed since the reader asked (its retry gap outlasted the wait): opened again for its
             * next try, which finds it open */
            this.openAgain(which.pluginId);
            return null;
        }
        const source = entry.live.module.sources.find(s => s.gameId === which.gameId);
        guardNotNull(source, `${which.pluginId} has no source for ${which.gameId}`);
        /* counted inside the call, so a close that waited for it sees the session */
        return this.inCall(entry, () => {
            const session = source.createSession(memory);
            return session ? this.wrapSession(entry, session) : null;
        });
    }

    holdWhileRead(pluginId: string): () => void {
        this.readers.set(pluginId, (this.readers.get(pluginId) ?? 0) + 1);
        const current = this.entries.get(pluginId);
        if (current) this.cancel(current);
        let held = true;
        return () => {
            if (!held) return;
            held = false;
            const left = (this.readers.get(pluginId) ?? 1) - 1;
            if (left > 0) this.readers.set(pluginId, left);
            else this.readers.delete(pluginId);
            if (left > 0) return;
            for (const entry of [...this.entries.values(), ...this.retiring])
                if (entry.manifest.id === pluginId) this.ended(entry);
        };
    }

    switchedOff(pluginId: string): SwitchedOff | null {
        const plugin = this.deps.loaded().plugins.find(p => p.manifest.id === pluginId);
        const wait = plugin
            ? this.limitsFor(plugin.manifest).restartWaitMs(this.clock.now())
            : null;
        return wait === null ? null : { retryInMs: wait };
    }

    /** The daemon runs on `next` now: a sandbox of a plugin it no longer has, or whose load was
     * replaced, closes once its sessions end (PLUGINLOAD-01); one kept is not touched. */
    reloaded(next: Pick<LoadedPlugins, 'sandboxes'>): void {
        for (const [id, entry] of [...this.entries])
            if (next.sandboxes.get(id) !== entry.loadSandbox) this.retire(id, entry);
    }

    private async openOnce(pluginId: string): Promise<OpenResult> {
        const loaded = this.deps.loaded();
        const plugin = loaded.plugins.find(p => p.manifest.id === pluginId);
        const load = loaded.sandboxes.get(pluginId);
        if (!plugin || !load) return { success: false, kind: 'not-loaded' };
        let current = this.entries.get(pluginId);
        /* a close in progress finishes first, then this opens it again (PLUGINLOAD-12) */
        if (current?.state === 'closing') {
            await current.finished;
            current = this.entries.get(pluginId);
        }
        if (current && current.loadSandbox !== load) {
            this.retire(pluginId, current);
            current = undefined;
        }
        if (current) return this.opened(pluginId, current);
        return this.makeEntry(plugin.manifest, plugin.dir, load);
    }

    private async makeEntry(
        manifest: PluginManifest,
        dir: string,
        load: { describedSha256: string },
    ): Promise<OpenResult> {
        const id = manifest.id;
        const limits = this.limitsFor(manifest);
        const wait = limits.restartWaitMs(this.clock.now());
        if (wait !== null && wait > 0) return { success: false, kind: 'switched-off' };
        const failed = this.failures.get(keyOf(manifest));
        if (failed && this.clock.now() - failed.at < RETRY_FAILED_OPEN_AFTER_MS)
            return { success: false, kind: 'failed' };
        const started = this.clock.now();
        const live = await this.startLive(manifest, dir, load, limits);
        if (typeof live === 'string') return this.failedOpen(manifest, live);
        if (this.deps.loaded().sandboxes.get(id) !== load) {
            /* reloaded while the engine was made: this one belongs to code that is gone */
            live.sandbox.dispose();
            return { success: false, kind: 'not-loaded' };
        }
        this.openedWell(manifest);
        const entry = new Entry(manifest, load, live, () => this.readers.get(id) ?? 0);
        this.entries.set(id, entry);
        this.deps.log(`[plugins] ${id}: opened in ${Math.round(this.clock.now() - started)} ms`);
        return this.opened(id, entry);
    }

    /* the plugin's code in an engine of its own, or why it can't be: nothing of the plugin's own
     * words goes further than the PC's log */
    private async startLive(
        manifest: PluginManifest,
        dir: string,
        load: { describedSha256: string },
        limits: PluginLimits,
    ): Promise<Live | string> {
        const makeEngine =
            this.deps.makeEngine ?? (() => loadQuickJs({ maxBytes: LIVE_ENGINE_MAX_BYTES }));
        try {
            const engine = await makeEngine();
            /* the plugin's file runs here, on the daemon's thread: named, so a long open is logged by
             * what it was */
            return daemonLoop.run(LOOP_TASK.pluginOpen, () =>
                openPluginLive(
                    engine,
                    dir,
                    { manifest, describedSha256: load.describedSha256 },
                    {
                        log: this.deps.log,
                        now: () => this.clock.now(),
                        limits,
                        ...(this.deps.onProblem ? { onProblem: this.deps.onProblem } : {}),
                    },
                ),
            );
        } catch (e) {
            /* Reported: the open fails with its kind, which the reader shows as a game it can't read
             * now, and the PC's log says why. */
            return `it would not start (${e instanceof Error ? e.message : String(e)})`;
        }
    }

    /* The log says each reason once (the retry is every 30 s); the player is told, in the core's words,
     * from the third failure in a row (PLUGINLOAD-08). The reason can hold the plugin's own words, so
     * it goes no further than the PC's log. */
    private failedOpen(manifest: PluginManifest, reason: string): OpenResult {
        const key = keyOf(manifest);
        const before = this.failures.get(key);
        const count = (before?.count ?? 0) + 1;
        if (before?.reason !== reason)
            this.deps.log(`[plugins] ${manifest.id} could not be opened: ${reason}`);
        let notice = before?.notice ?? null;
        if (count >= FAILURES_BEFORE_NOTICE && notice === null) {
            notice = `The plugin ${manifest.id} could not be started, so its games can't be read now. The reason is in Mabel's log on this PC.`;
            this.deps.say?.(notice);
        }
        this.failures.set(key, { at: this.clock.now(), count, reason, notice });
        return { success: false, kind: 'failed' };
    }

    /* an open that worked ends the run of failures, and takes back the notice it caused */
    private openedWell(manifest: PluginManifest): void {
        const key = keyOf(manifest);
        const failed = this.failures.get(key);
        if (!failed) return;
        this.failures.delete(key);
        if (failed.notice !== null) this.deps.say?.(null, failed.notice);
    }

    private opened(pluginId: string, entry: Entry): OpenResult {
        /* asked for, so wanted for a while more */
        if (!entry.needed) this.arm(entry);
        const hold = () => {
            entry.holds++;
            this.cancel(entry);
            let held = true;
            return () => {
                if (!held) return;
                held = false;
                entry.holds--;
                this.ended(entry);
            };
        };
        return { success: true, kind: 'opened', value: { pluginId, hold } };
    }

    private limitsFor(manifest: PluginManifest): PluginLimits {
        const key = keyOf(manifest);
        const kept = this.limits.get(key);
        if (kept) return kept;
        const made = new PluginLimits();
        this.limits.set(key, made);
        return made;
    }

    private openAgain(pluginId: string): void {
        /* nothing waits on it: a failure is logged in the handler, and the reader asks again */
        void this.open(pluginId).then(opened => {
            if (!opened.success)
                this.deps.log(`[plugins] ${pluginId} could not be opened again: ${opened.kind}`);
        });
    }

    private inCall<T>(entry: Entry, run: () => T): T {
        entry.busy++;
        try {
            return run();
        } finally {
            entry.busy--;
            if (entry.busy === 0 && entry.closeWanted) this.closeWhenIdle(entry);
        }
    }

    private wrapSession(entry: Entry, session: PluginSession): PluginSession {
        entry.sessions++;
        this.cancel(entry);
        let closed = false;
        return {
            poll: () => this.inCall(entry, () => session.poll()),
            switchedOff: () => session.switchedOff?.() ?? null,
            close: () => {
                if (closed) return;
                closed = true;
                try {
                    this.inCall(entry, () => session.close());
                } finally {
                    entry.sessions--;
                    this.ended(entry);
                }
            },
        };
    }

    private arm(entry: Entry): void {
        this.cancel(entry);
        entry.cancelTimer = this.clock.after(CLOSE_AFTER_MS, () => {
            entry.cancelTimer = null;
            this.closeWhenIdle(entry);
        });
    }

    private cancel(entry: Entry): void {
        entry.cancelTimer?.();
        entry.cancelTimer = null;
    }

    /* the last session or hold ended: the wait starts, unless the plugin is leaving */
    private ended(entry: Entry): void {
        if (entry.needed) return;
        if (entry.retired) this.closeWhenIdle(entry);
        else if (entry.state === 'open') this.arm(entry);
        this.collectIfQuiet();
    }

    private retire(pluginId: string, entry: Entry): void {
        entry.retired = true;
        if (this.entries.get(pluginId) === entry) this.entries.delete(pluginId);
        this.retiring.add(entry);
        this.closeWhenIdle(entry);
    }

    /* never closes what a reader holds or a call is using (PLUGINLOAD-01, 12) */
    private closeWhenIdle(entry: Entry): void {
        if (entry.state !== 'open') return;
        if (entry.needed) {
            /* a close that waited for a call found a session when it ended */
            entry.closeWanted = false;
            return;
        }
        if (entry.busy > 0) {
            entry.closeWanted = true;
            return;
        }
        this.close(entry);
    }

    private close(entry: Entry): void {
        entry.state = 'closing';
        this.cancel(entry);
        const { id } = entry.manifest;
        try {
            entry.live?.sandbox.dispose();
        } catch (e) {
            /* Reported: a problem record and a log line (PLUGINLOAD-09); the plugin is described all
             * the same, and nothing is thrown at whoever closed it. */
            this.closeFailed(entry, e);
        } finally {
            /* every reference to the engine goes, so its memory can be freed (PLUGINLOAD-14) */
            entry.live = null;
            if (this.entries.get(id) === entry) this.entries.delete(id);
            this.retiring.delete(entry);
            entry.finish();
        }
        this.collectPending = true;
        this.collectIfQuiet();
    }

    private closeFailed(entry: Entry, e: unknown): void {
        const { id, version, sdkApi } = entry.manifest;
        this.deps.log(
            `[plugins] ${id}: closing failed: ${e instanceof Error ? e.message : String(e)}`,
        );
        /* a record has no field for the plugin's own words: only that it threw */
        this.deps.onProblem?.(
            { source: 'plugin', plugin: { id, version, sdkApi }, problem: { kind: 'threw' } },
            undefined,
            'closeSession',
        );
    }

    /* a collection only while no game is attached (PLUGINLOAD-13): it stops the thread a moment */
    private collectIfQuiet(): void {
        if (!this.collectPending || this.attached() > 0) return;
        this.collectPending = false;
        try {
            (this.deps.collect ?? collectGarbage)();
        } catch (e) {
            /* Reported: the memory stays until Node collects by itself, and the PC's log says so. */
            this.deps.log(
                `[plugins] no collection after a close: ${e instanceof Error ? e.message : String(e)}`,
            );
        }
    }

    private attached(): number {
        let n = 0;
        for (const count of this.readers.values()) n += count;
        for (const entry of [...this.entries.values(), ...this.retiring])
            n += entry.sessions + entry.holds;
        return n;
    }
}
