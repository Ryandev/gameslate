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

function logIfNew(previous: string | null, what: string, e: unknown): string {
    const message = e instanceof Error ? e.message : String(e);
    if (message !== previous) console.error(`${what}: ${message}`);
    return message;
}

/**
 * Reads a game straight from `/proc/<pid>/mem` when it is the daemon's own user. Covers
 * Wine/Proton (`PR_SET_PTRACER_ANY`) and games started outside `gameslate run --`, and stands
 * aside whenever a launch wrapper is streaming instead.
 *
 * It also fills stats an older wrapper (from a bundle before a daemon upgrade) leaves out, live,
 * without restarting the game.
 */
export class DirectAttach {
    private pid: number | null = null;
    private plugin: GamePlugin | null = null;
    private session: PluginSession | null = null;
    private lastScanAt = 0;
    private lastAttachError: string | null = null;
    private enrichInterval = { gameId: '', ms: ENRICH_SCAN_INTERVAL_MS };
    private readonly myUid = process.getuid ? process.getuid() : -1;

    constructor(
        private readonly daemon: Pick<
            GameSlateDaemon,
            'hasIpcBridge' | 'ingestGameState' | 'ingestGameStopped' | 'reportUnsupported'
        >,
        private plugins: readonly GamePlugin[],
        /** Where attach notices go (the gameslate command's stdout). */
        private readonly log: (line: string) => void,
    ) {}

    /** The memory sources it may attach with (the cog's switches changed); drops a session whose
     * source was switched off. */
    setPlugins(plugins: readonly GamePlugin[]): void {
        this.plugins = plugins;
        if (this.plugin && !plugins.includes(this.plugin)) this.close(true);
    }

    close(notifyStopped: boolean): void {
        if (this.session) {
            try {
                this.session.close();
            } catch {
                /* The game already exited; its memory file is gone with it. */
            }
            this.session = null;
        }
        if (notifyStopped && this.plugin && !this.daemon.hasIpcBridge()) {
            this.daemon.ingestGameStopped(this.plugin.gameId);
        }
        this.pid = null;
        this.plugin = null;
    }

    /** One timer tick: poll the attached game, or look for one. Idle while a wrapper streams. */
    pollTick(): void {
        if (this.daemon.hasIpcBridge()) return;
        if (this.session && this.pid !== null && this.plugin) {
            if (!fs.existsSync(`/proc/${this.pid}`)) {
                this.close(true);
                return;
            }
            const st = this.session.poll();
            if (st) {
                this.daemon.ingestGameState(
                    this.plugin.gameId,
                    this.plugin.stateSchemaVersion,
                    this.plugin.capabilities,
                    st,
                );
            }
            return;
        }
        const now = Date.now();
        if (now - this.lastScanAt < SCAN_INTERVAL_MS) return;
        this.lastScanAt = now;
        this.tryAttach();
    }

    /** The wrapper's state, with stats an older wrapper omits filled from a direct read. */
    enrich(gameId: string, state: GameState): GameState {
        const mayOmit = this.plugins.find(p => p.gameId === gameId)?.wrapperMayOmitStats ?? [];
        if (!bridgeStateNeedsEnrich(state, mayOmit).any) return state;
        this.ensureSessionFor(gameId);
        if (this.session && this.plugin?.gameId === gameId) {
            const fresh = this.session.poll();
            if (fresh) return enrichBridgeState(state, fresh, mayOmit);
        }
        return state;
    }

    /** Drops a session whose game exited and attaches to this game, backing off while it fails. */
    private ensureSessionFor(gameId: string): void {
        if (this.session && this.pid !== null && !fs.existsSync(`/proc/${this.pid}`)) {
            this.close(false);
        }
        if (this.session && this.plugin?.gameId === gameId) return;
        if (this.enrichInterval.gameId !== gameId) {
            this.enrichInterval = { gameId, ms: ENRICH_SCAN_INTERVAL_MS };
        }
        const now = Date.now();
        if (now - this.lastScanAt < this.enrichInterval.ms) return;
        this.lastScanAt = now;
        if (this.session) this.close(false);
        const attached = this.tryAttach(gameId);
        this.enrichInterval.ms = attached
            ? ENRICH_SCAN_INTERVAL_MS
            : Math.min(this.enrichInterval.ms * 2, ENRICH_MAX_INTERVAL_MS);
    }

    private tryAttach(onlyGameId?: string): boolean {
        try {
            let unsupported: string | null = null;
            for (const pid of this.ownProcessIds()) {
                const outcome = this.attachTo(pid, onlyGameId);
                if (outcome === true) return true;
                unsupported ??= outcome;
            }
            /* A full scan (not a per-game enrich) tells the player when their game can't be read */
            if (!onlyGameId) this.daemon.reportUnsupported(unsupported);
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

    /** true when attached; otherwise why this process can't be read (null: it isn't a game). */
    private attachTo(pid: number, onlyGameId?: string): true | string | null {
        const { plugin, peExePath, n64Rom, unsupportedDetail } = matchPluginForPid(
            pid,
            this.plugins,
        );
        if (!plugin || (onlyGameId && plugin.gameId !== onlyGameId))
            return unsupportedDetail ?? null;
        const reader = LinuxProcMemoryReader.open(pid, peExePath);
        if (!reader) return null;
        let created: ReturnType<typeof openPluginSession>;
        try {
            created = openPluginSession(plugin, reader, n64Rom);
        } catch (e) {
            /* One process that matched but can't be read (an emulator's RAM not found, or found
             * twice; a wrapper script with the ROM on its command line) mustn't end the scan:
             * the next pid may be the game. The player is told why. */
            this.lastAttachError = logIfNew(this.lastAttachError, 'Direct attach failed', e);
            return `${plugin.gameId}: ${e instanceof Error ? e.message : String(e)}`;
        }
        if (!created) return null;
        this.pid = pid;
        this.plugin = plugin;
        this.session = created;
        this.log(`Attached directly to ${plugin.gameId} (PID ${pid})`);
        return true;
    }
}
