import fs from 'node:fs';
import type { GameState } from '@gameslate/sdk';
import {
    LinuxProcMemoryReader,
    openPluginSession,
    readCommandLine,
    type GamePlugin,
    type PluginSession,
} from '@gameslate/sources';
import { bridgeStateNeedsEnrich, enrichBridgeState } from './enrich-bridge-state.js';
import { readProcStat, wrapperOf, type ReadProcStat } from './launch-descent.js';
import { matchPluginForPid } from './process-match.js';
import type { GameSlateDaemon } from './server.js';

/**
 * Whether a process is GameSlate itself (a launch wrapper, `gameslate run -- <game>`): the same
 * script as this daemon. A wrapper carries the game's ROM on its command line and copies of the
 * game's RAM from its own search, so reading it as the game streams a stale copy (2026-12-01,
 * Dr. Mario under RetroArch on a machine without Yama).
 */
export function isGameSlateProcess(
    args: readonly string[],
    ownScript: string | undefined,
): boolean {
    return ownScript !== undefined && args[1] === ownScript;
}

export const DIRECT_POLL_MS = 200;
/* /proc scans are cheap but not free: at most this often while looking for a game. */
const SCAN_INTERVAL_MS = 1200;
const ENRICH_SCAN_INTERVAL_MS = 1500;
/*
 * A wrapper-launched game usually can't be read by the daemon at all (ptrace_scope=1: only the
 * wrapper, its parent, may), and each failed attempt parses the game's symbol table again. So
 * enrich attempts back off, doubling to this, until one works or the game changes.
 */
const ENRICH_MAX_INTERVAL_MS = 60_000;

/** The Steam launch option that runs a game through GameSlate (README, install step 5). */
export const STEAM_LAUNCH_OPTION = '~/.local/bin/gameslate run -- %command%';
const N64_LAUNCHER = '~/.local/bin/n64-gameslate';
const PS1_LAUNCHER = '~/.local/bin/ps1-gameslate';

/**
 * What the player is told about a game GameSlate can read but didn't launch: memory is read only
 * from games launched through GameSlate ("Closing the sandbox" item 4).
 */
export function launchThroughGameSlate(
    title: string,
    consoleLauncher: boolean | 'n64' | 'psx' = false,
): string {
    const steam = `Launch ${title} through GameSlate to read it: in Steam, set its launch options to ${STEAM_LAUNCH_OPTION}`;
    if (consoleLauncher === true || consoleLauncher === 'n64') {
        return `${steam} (for ChimeraOS's N64 launcher, use ${N64_LAUNCHER})`;
    }
    if (consoleLauncher === 'psx') {
        return `${steam} (for ChimeraOS's PS1 launcher, use ${PS1_LAUNCHER})`;
    }
    return steam;
}

/** A game that runs but isn't read, and what the player is told. */
interface UnreadGame {
    kind: 'not-launched' | 'unsupported';
    notice: string;
}

function logIfNew(previous: string | null, what: string, e: unknown): string {
    const message = e instanceof Error ? e.message : String(e);
    if (message !== previous) console.error(`${what}: ${message}`);
    return message;
}

/**
 * The daemon's own look at the user's processes. It reads memory only from a game descended from
 * a launch wrapper that is connected now and introduced itself (`launch-descent.ts`), and only to
 * fill stats an older wrapper (from a bundle before a daemon upgrade) leaves out, live, without
 * restarting the game. A wrapper from before `bridge:hello` (core 2.3.0 and older) isn't known,
 * so its game is filled only once relaunched.
 *
 * While no wrapper is connected, it tells the player about a game it would read if it had been
 * launched through GameSlate, or one it can't read at all, instead of showing nothing.
 */
export class DirectAttach {
    private attached: { pid: number; startTime: string } | null = null;
    private plugin: GamePlugin | null = null;
    private session: PluginSession | null = null;
    private lastScanAt = 0;
    private lastAttachError: string | null = null;
    /* whether the notice up now is this scan's "Launch <game> through GameSlate" */
    private launchNoticeShown = false;
    private enrichInterval = { gameId: '', ms: ENRICH_SCAN_INTERVAL_MS };
    private readonly myUid = process.getuid ? process.getuid() : -1;

    constructor(
        private readonly daemon: Pick<
            GameSlateDaemon,
            | 'activeGame'
            | 'hasIpcBridge'
            | 'hasUnintroducedWrapper'
            | 'launchWrappers'
            | 'reportUnsupported'
        >,
        private plugins: readonly GamePlugin[],
        private readonly host: {
            /** A game's title, as the player knows it (its plugin's manifest). */
            titleOf: (gameId: string) => string;
            /** Where attach notices go (the gameslate command's stdout). */
            log: (line: string) => void;
        },
        private readonly readStat: ReadProcStat = readProcStat,
    ) {}

    /** The memory sources it may attach with (the cog's switches changed); drops a session whose
     * source was switched off. */
    setPlugins(plugins: readonly GamePlugin[]): void {
        this.plugins = plugins;
        if (this.plugin && !plugins.includes(this.plugin)) this.close();
    }

    close(): void {
        if (this.session) {
            try {
                this.session.close();
            } catch {
                /* The game already exited; its memory file is gone with it. */
            }
            this.session = null;
        }
        this.attached = null;
        this.plugin = null;
    }

    /**
     * One timer tick while no game streams: say what runs that can't be read. While a wrapper is
     * connected, its own reports stand, and only a game outside every wrapper is added (a Proton
     * game whose process escaped the wrapper's tree shows here rather than as silence).
     */
    pollTick(): void {
        const bridge = this.daemon.hasIpcBridge();
        /* its wrapper disconnected: nothing of it may be read any more */
        if (!bridge && this.session) this.close();
        if (this.daemon.activeGame() !== null) return;
        const now = Date.now();
        if (now - this.lastScanAt < SCAN_INTERVAL_MS) return;
        this.lastScanAt = now;
        let found: UnreadGame | null;
        try {
            found = this.unreadGame();
        } catch (e) {
            /* a timer's throw would stop the daemon: say so, rather than leave an old notice up */
            const message = logIfNew(this.lastAttachError, 'Process scan failed', e);
            this.lastAttachError = message;
            this.daemon.reportUnsupported(`GameSlate couldn't check the running games: ${message}`);
            return;
        }
        if (!bridge) {
            this.launchNoticeShown = found?.kind === 'not-launched';
            this.daemon.reportUnsupported(found?.notice ?? null);
            return;
        }
        /* a wrapper from before `bridge:hello` may have launched it: unknown, so not claimed */
        if (found?.kind === 'not-launched' && !this.daemon.hasUnintroducedWrapper()) {
            this.launchNoticeShown = true;
            this.daemon.reportUnsupported(found.notice);
        } else if (this.launchNoticeShown) {
            /* its own notice, gone stale (the game was relaunched through a wrapper); a
             * wrapper's own reports are left alone */
            this.launchNoticeShown = false;
            this.daemon.reportUnsupported(null);
        }
    }

    /** The wrapper's state, with what an older wrapper omits filled from a direct read. */
    enrich(gameId: string, state: GameState): GameState {
        const mayOmit = this.plugins.find(p => p.gameId === gameId)?.wrapperMayOmit ?? {};
        if (!bridgeStateNeedsEnrich(state, mayOmit).any) return state;
        try {
            this.ensureSessionFor(gameId);
        } catch (e) {
            /* descent couldn't be proved (wrapperOf threw): read nothing, keep the wrapper's state */
            this.lastAttachError = logIfNew(this.lastAttachError, 'Direct attach failed', e);
            this.close();
            return state;
        }
        if (this.session && this.plugin?.gameId === gameId) {
            const fresh = this.session.poll();
            if (fresh) return enrichBridgeState(state, fresh, mayOmit);
        }
        return state;
    }

    /* The first game found that can't be read, and why: launched outside GameSlate, or a build
     * no plugin reads. Games a connected wrapper launched are its own to report. */
    private unreadGame(): UnreadGame | null {
        const wrappers = this.daemon.launchWrappers();
        let unsupported: string | null = null;
        for (const pid of this.ownProcessIds()) {
            if (wrapperOf(pid, wrappers, this.readStat) !== null) continue;
            const { plugin, n64Rom, psxDisc, unsupportedDetail } = matchPluginForPid(
                pid,
                this.plugins,
            );
            if (plugin) {
                const title = this.host.titleOf(plugin.gameId);
                const launcher =
                    n64Rom !== undefined ? 'n64' : psxDisc !== undefined ? 'psx' : false;
                return {
                    kind: 'not-launched',
                    notice: launchThroughGameSlate(title, launcher),
                };
            }
            unsupported ??= unsupportedDetail ?? null;
        }
        return unsupported === null ? null : { kind: 'unsupported', notice: unsupported };
    }

    /* The attached process is the one it attached to, and its wrapper is still connected. */
    private stillLaunched(): boolean {
        const at = this.attached;
        if (!at) return false;
        return (
            this.readStat(at.pid)?.startTime === at.startTime &&
            wrapperOf(at.pid, this.daemon.launchWrappers(), this.readStat) !== null
        );
    }

    /** Drops a session whose game exited and attaches to this game, backing off while it fails. */
    private ensureSessionFor(gameId: string): void {
        if (this.session && !this.stillLaunched()) this.close();
        if (this.session && this.plugin?.gameId === gameId) return;
        if (this.enrichInterval.gameId !== gameId) {
            this.enrichInterval = { gameId, ms: ENRICH_SCAN_INTERVAL_MS };
        }
        const now = Date.now();
        if (now - this.lastScanAt < this.enrichInterval.ms) return;
        this.lastScanAt = now;
        if (this.session) this.close();
        const attached = this.tryAttach(gameId);
        this.enrichInterval.ms = attached
            ? ENRICH_SCAN_INTERVAL_MS
            : Math.min(this.enrichInterval.ms * 2, ENRICH_MAX_INTERVAL_MS);
    }

    private tryAttach(gameId: string): boolean {
        try {
            const wrappers = this.daemon.launchWrappers();
            for (const pid of this.ownProcessIds()) {
                /* only what a connected wrapper launched; anything else is never opened */
                if (wrapperOf(pid, wrappers, this.readStat) === null) continue;
                if (this.attachTo(pid, gameId)) return true;
            }
        } catch (e) {
            /* Usually a plugin bug in createSession; retried every scan, so log each new one once. */
            this.lastAttachError = logIfNew(this.lastAttachError, 'Direct attach failed', e);
        }
        return false;
    }

    /** Process ids owned by this user, excluding GameSlate's own processes and kernel threads. */
    private ownProcessIds(): number[] {
        return fs.readdirSync('/proc').flatMap(entry => {
            if (!/^\d+$/.test(entry)) return [];
            const pid = Number(entry);
            if (pid === process.pid || pid <= 2) return [];
            try {
                if (this.myUid >= 0 && fs.statSync(`/proc/${pid}`).uid !== this.myUid) return [];
            } catch {
                /* The process exited between readdir and stat. */
                return [];
            }
            if (isGameSlateProcess(readCommandLine(pid), process.argv[1])) return [];
            return [pid];
        });
    }

    /** Whether it attached to `pid`, a descendant of a connected wrapper, as `gameId`. */
    private attachTo(pid: number, gameId: string): boolean {
        const { plugin, peExePath, n64Rom, psxDisc } = matchPluginForPid(pid, this.plugins);
        if (plugin?.gameId !== gameId) return false;
        const startTime = this.readStat(pid)?.startTime;
        if (startTime === undefined) return false;
        const reader = LinuxProcMemoryReader.open(pid, peExePath);
        if (!reader) return false;
        let created: ReturnType<typeof openPluginSession>;
        try {
            created = openPluginSession(plugin, reader, n64Rom, psxDisc);
        } catch (e) {
            /* One process that matched but can't be read (an emulator's RAM not found, or found
             * twice) mustn't end the scan: the next pid may be the game. */
            this.lastAttachError = logIfNew(this.lastAttachError, 'Direct attach failed', e);
            return false;
        }
        if (!created) return false;
        this.attached = { pid, startTime };
        this.plugin = plugin;
        this.session = created;
        this.host.log(
            `Attached directly to ${plugin.gameId} (PID ${pid}) to fill its wrapper's stats`,
        );
        return true;
    }
}
