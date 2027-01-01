import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { guardNotNull, isPluginByGame, type PluginManifest } from '@mabelguide/sdk';
import { entryKey, keyOf } from './opener-keys.js';
import type { GameMemory, PluginSession, SwitchedOff } from '@mabelguide/sdk/plugin';
import {
    LIVE_ENGINE_MAX_BYTES,
    loadQuickJs,
    openPluginLive,
    PluginLimits,
    type InspectOptions,
} from '@mabelguide/sdk/host';
import { Entry, usedLongestAgo, type Live } from './open-entry.js';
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

/** How many games of a plugin by game are open at once (GAMECODE-19). */
export const MAX_OPEN_GAMES = 2;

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
    /** the sdk version this core speaks, for a plugin's `minSdk`: a test gives its own */
    sdkVersion?: string;
}

export class EnginePluginOpener implements PluginOpener, SessionRoute {
    private readonly entries = new Map<string, Entry>();
    private readonly retiring = new Set<Entry>();
    private readonly opening = new Map<string, Promise<OpenResult>>();
    /* kept across closes, for a plugin's id and all its files, shared by its open games: a breach in
     * one switches the plugin off (GAMECODE-18); nothing a close does renews them (PLUGINLOAD-10, 21) */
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

    stateOf(pluginId: string, gameId?: string): PluginState {
        return this.entries.get(entryKey(pluginId, gameId))?.state ?? 'described';
    }

    /** Opens the plugin; a plugin by game is opened for one game, in an engine of its own. */
    open(pluginId: string, gameId?: string): Promise<OpenResult> {
        this.asked++;
        const key = entryKey(pluginId, this.isByGame(pluginId) ? gameId : undefined);
        const inFlight = this.opening.get(key);
        if (inFlight) return inFlight;
        const started = this.openOnce(pluginId, gameId).finally(() => this.opening.delete(key));
        this.opening.set(key, started);
        return started;
    }

    createSession(
        which: { pluginId: string; gameId: string },
        memory: GameMemory,
    ): PluginSession | null {
        const gameId = this.isByGame(which.pluginId) ? which.gameId : undefined;
        const entry = this.entries.get(entryKey(which.pluginId, gameId));
        if (!entry?.live || entry.state !== 'open') {
            /* closed since the reader asked (its retry gap outlasted the wait): opened again for its
             * next try, which finds it open */
            this.openAgain(which.pluginId, gameId);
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

    holdWhileRead(pluginId: string, gameId?: string): () => void {
        const key = entryKey(pluginId, this.isByGame(pluginId) ? gameId : undefined);
        this.readers.set(key, (this.readers.get(key) ?? 0) + 1);
        const current = this.entries.get(key);
        if (current) this.cancel(current);
        let held = true;
        return () => {
            if (!held) return;
            held = false;
            const left = (this.readers.get(key) ?? 1) - 1;
            if (left > 0) this.readers.set(key, left);
            else this.readers.delete(key);
            if (left > 0) return;
            for (const entry of [...this.entries.values(), ...this.retiring])
                if (entry.key === key) this.ended(entry);
        };
    }

    /* the plugin's, whichever game asks (GAMECODE-18) */
    switchedOff(pluginId: string, _gameId?: string): SwitchedOff | null {
        const plugin = this.deps.loaded().plugins.find(p => p.manifest.id === pluginId);
        const wait = plugin
            ? this.limitsFor(plugin.manifest).restartWaitMs(this.clock.now())
            : null;
        return wait === null ? null : { retryInMs: wait };
    }

    /** The daemon runs on `next` now: a sandbox of a plugin it no longer has, or whose load was
     * replaced, closes once its sessions end (PLUGINLOAD-01); one kept is not touched. */
    reloaded(next: Pick<LoadedPlugins, 'sandboxes'>): void {
        for (const [key, entry] of [...this.entries])
            if (next.sandboxes.get(entry.manifest.id) !== entry.loadSandbox)
                this.retire(key, entry);
    }

    /* whether the loaded plugin has a file for each game and none of its own */
    private isByGame(pluginId: string): boolean {
        const plugin = this.deps.loaded().plugins.find(p => p.manifest.id === pluginId);
        return plugin !== undefined && isPluginByGame(plugin.manifest);
    }

    private async openOnce(pluginId: string, asked: string | undefined): Promise<OpenResult> {
        const loaded = this.deps.loaded();
        const plugin = loaded.plugins.find(p => p.manifest.id === pluginId);
        const load = loaded.sandboxes.get(pluginId);
        if (!plugin || !load) return { success: false, kind: 'not-loaded' };
        /* a plugin by game is opened for a game it has, and only that one */
        const byGame = isPluginByGame(plugin.manifest);
        const gameId = byGame ? asked : undefined;
        if (byGame && !plugin.manifest.games.some(g => g.id === gameId))
            return { success: false, kind: 'not-loaded' };
        const key = entryKey(pluginId, gameId);
        let current = this.entries.get(key);
        /* a close in progress finishes first, then this opens it again (PLUGINLOAD-12) */
        if (current?.state === 'closing') {
            await current.finished;
            current = this.entries.get(key);
        }
        if (current && current.loadSandbox !== load) {
            this.retire(key, current);
            current = undefined;
        }
        if (current) return this.opened(pluginId, current);
        return this.makeEntry(plugin.manifest, plugin.dir, load, gameId);
    }

    private async makeEntry(
        manifest: PluginManifest,
        dir: string,
        load: { describedSha256: string | null },
        gameId: string | undefined,
    ): Promise<OpenResult> {
        const id = manifest.id;
        const key = entryKey(id, gameId);
        const limits = this.limitsFor(manifest);
        const wait = limits.restartWaitMs(this.clock.now());
        if (wait !== null && wait > 0) return { success: false, kind: 'switched-off' };
        const failed = this.failures.get(keyOf(manifest, gameId));
        if (failed && this.clock.now() - failed.at < RETRY_FAILED_OPEN_AFTER_MS)
            return { success: false, kind: 'failed' };
        if (!this.makeRoom(manifest, gameId, key)) return { success: false, kind: 'failed' };
        const started = this.clock.now();
        const kept = {
            manifest,
            describedSha256: load.describedSha256,
            ...(gameId === undefined ? {} : { gameId }),
        };
        const live = await this.startLive(kept, dir, limits);
        if (typeof live === 'string') return this.failedOpen(manifest, gameId, live);
        if (this.deps.loaded().sandboxes.get(id) !== load) {
            /* reloaded while the engine was made: this one belongs to code that is gone */
            live.sandbox.dispose();
            return { success: false, kind: 'not-loaded' };
        }
        /* another game of the plugin may have opened while this engine was made */
        if (!this.makeRoom(manifest, gameId, key)) {
            live.sandbox.dispose();
            return { success: false, kind: 'failed' };
        }
        this.openedWell(manifest, gameId);
        const entry = new Entry({
            manifest,
            gameId,
            key,
            loadSandbox: load,
            live,
            readers: () => this.readers.get(key) ?? 0,
        });
        entry.usedAt = this.clock.now();
        this.entries.set(key, entry);
        const name = gameId === undefined ? id : `${id} ${gameId}`;
        this.deps.log(`[plugins] ${name}: opened in ${Math.round(this.clock.now() - started)} ms`);
        return this.opened(id, entry);
    }

    /* the plugin's code in an engine of its own, or why it can't be: nothing of the plugin's own
     * words goes further than the PC's log */
    private async startLive(
        kept: { manifest: PluginManifest; describedSha256: string | null; gameId?: string },
        dir: string,
        limits: PluginLimits,
    ): Promise<Live | string> {
        const makeEngine =
            this.deps.makeEngine ?? (() => loadQuickJs({ maxBytes: LIVE_ENGINE_MAX_BYTES }));
        try {
            const engine = await makeEngine();
            /* the plugin's file runs here, on the daemon's thread: named, so a long open is logged by
             * what it was */
            return daemonLoop.run(LOOP_TASK.pluginOpen, () =>
                openPluginLive(engine, dir, kept, {
                    log: this.deps.log,
                    now: () => this.clock.now(),
                    limits,
                    ...(this.deps.sdkVersion ? { sdkVersion: this.deps.sdkVersion } : {}),
                    ...(this.deps.onProblem ? { onProblem: this.deps.onProblem } : {}),
                }),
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
    private failedOpen(
        manifest: PluginManifest,
        gameId: string | undefined,
        reason: string,
    ): OpenResult {
        const key = keyOf(manifest, gameId);
        const name = gameId === undefined ? manifest.id : `${manifest.id} ${gameId}`;
        const before = this.failures.get(key);
        const count = (before?.count ?? 0) + 1;
        if (before?.reason !== reason)
            this.deps.log(`[plugins] ${name} could not be opened: ${reason}`);
        let notice = before?.notice ?? null;
        if (count >= FAILURES_BEFORE_NOTICE && notice === null) {
            notice =
                gameId === undefined
                    ? `The plugin ${manifest.id} could not be started, so its games can't be read now. The reason is in Mabel's log on this PC.`
                    : `The plugin ${manifest.id} could not be started for ${gameId}, so that game can't be read now. The reason is in Mabel's log on this PC.`;
            this.deps.say?.(notice);
        }
        this.failures.set(key, { at: this.clock.now(), count, reason, notice });
        return { success: false, kind: 'failed' };
    }

    /* an open that worked ends the run of failures, and takes back the notice it caused */
    private openedWell(manifest: PluginManifest, gameId: string | undefined): void {
        const key = keyOf(manifest, gameId);
        const failed = this.failures.get(key);
        if (!failed) return;
        this.failures.delete(key);
        if (failed.notice !== null) this.deps.say?.(null, failed.notice);
    }

    private opened(pluginId: string, entry: Entry): OpenResult {
        entry.usedAt = this.clock.now();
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

    /* A plugin by game has at most two games open (GAMECODE-19): a third closes the one used longest
     * ago that no reader holds, or is not opened when both are read. False: no room, and the log says why. */
    private makeRoom(manifest: PluginManifest, gameId: string | undefined, key: string): boolean {
        if (gameId === undefined) return true;
        const open = [...this.entries.values()].filter(
            e => e.manifest.id === manifest.id && e.key !== key && e.state === 'open',
        );
        if (open.length < MAX_OPEN_GAMES) return true;
        const oldest = usedLongestAgo(open);
        const name = `${manifest.id} ${gameId}`;
        this.deps.log(
            oldest
                ? `[plugins] ${name}: closing ${oldest.gameId}, used longest ago (two games at most)`
                : `[plugins] ${name} not opened: two games of the plugin are being read`,
        );
        if (oldest) this.close(oldest);
        return oldest !== undefined;
    }

    /* limits are the plugin's and all its files', not a game's (GAMECODE-18) */
    private limitsFor(manifest: PluginManifest): PluginLimits {
        const key = keyOf(manifest, undefined);
        const kept = this.limits.get(key);
        if (kept) return kept;
        const made = new PluginLimits();
        this.limits.set(key, made);
        return made;
    }

    private openAgain(pluginId: string, gameId: string | undefined): void {
        /* nothing waits on it: a failure is logged in the handler, and the reader asks again */
        void this.open(pluginId, gameId).then(opened => {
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

    private retire(key: string, entry: Entry): void {
        entry.retired = true;
        if (this.entries.get(key) === entry) this.entries.delete(key);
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
        try {
            entry.live?.sandbox.dispose();
        } catch (e) {
            /* Reported: a problem record and a log line (PLUGINLOAD-09); the plugin is described all
             * the same, and nothing is thrown at whoever closed it. */
            this.closeFailed(entry, e);
        } finally {
            /* every reference to the engine goes, so its memory can be freed (PLUGINLOAD-14) */
            entry.live = null;
            if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key);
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
