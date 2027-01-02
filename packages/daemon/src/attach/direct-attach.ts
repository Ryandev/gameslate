import type { GameState } from '@mabelguide/sdk';
import {
    currentOs,
    monotonicMs,
    openPluginSession,
    type PluginSession,
    processesOf,
} from '@mabelguide/sources';
import type { PinnedSource } from '../config/build-pins.js';
import { openedFirst } from './open-first.js';
import { PidMatchCache, type PidIdentity } from './pid-match-cache.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import type { FoundVersion } from '../unsupported-version.js';
import { bridgeStateNeedsEnrich, enrichBridgeState } from '../pack/enrich-bridge-state.js';
import { readProcStat, wrapperOf, type ReadProcStat } from './launch-descent.js';
import { isMabelProcess, logRefused, neverReadNotice } from './never-read.js';
import { gameOnCommandLine, matchPluginForPid, type NoticeGame } from './process-match.js';
import { notReadNotice } from './reading-blocks.js';
import { waitsToRestart } from './restart-wait.js';
import { afterOpen, openStep } from './open-step.js';
import { TickPace } from './tick-pace.js';
import { LOOP_TASK } from '../loop-watch.js';
import type { PluginOpener } from '../plugins/plugin-opener.js';
import { linuxGameOnCommandLine, wasGiven } from './linux-command-line.js';
import { windowsGameOnCommandLine } from './windows-command-line.js';
import { mayMapImagesOf } from './may-map-images.js';
import type { MabelDaemon } from '../server.js';

export { isMabelProcess };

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

/** The Steam launch option that runs a game through Mabel (README, install step 5). */
export const STEAM_LAUNCH_OPTION = '~/.local/bin/mabel run -- %command%';
/**
 * What the player is told about a game Mabel can read but didn't launch: memory is read only
 * from games launched through Mabel ("Closing the sandbox" item 4). An emulated game's
 * platform may name its own launcher (`Platform.launcherHint`).
 */
export function launchThroughMabel(title: string, launcherHint?: string): string {
    const steam = `Launch ${title} through Mabel to read it: in Steam, set its launch options to ${STEAM_LAUNCH_OPTION}`;
    return launcherHint ? `${steam} (${launcherHint})` : steam;
}

/** A game that runs but isn't read, and what the player is told. */
interface UnreadGame {
    kind: 'not-launched' | 'unsupported';
    notice: string;
    /** the plain-words screen's facts, when the notice is a known game in an unchecked version */
    found?: FoundVersion;
}

function logIfNew(previous: string | null, what: string, e: unknown): string {
    const message = e instanceof Error ? e.message : String(e);
    if (message !== previous) console.error(`${what}: ${message}`);
    return message;
}

/**
 * The daemon's own look at the user's processes. It reads memory only from a game descended from
 * a launch wrapper that is connected now and introduced itself (`attach/launch-descent.ts`), and only to
 * fill stats an older wrapper (from a bundle before a daemon upgrade) leaves out, live, without
 * restarting the game. A wrapper from before `bridge:hello` (core 2.3.0 and older) isn't known,
 * so its game is filled only once relaunched.
 *
 * While no wrapper is connected, it tells the player about a game it would read if it had been
 * launched through Mabel, or one it can't read at all, instead of showing nothing.
 */
export class DirectAttach {
    private attached: { pid: number; startTime: string } | null = null;
    private plugin: PinnedSource | null = null;
    private session: PluginSession | null = null;
    /* what the session last read: it stands while the reader rests (REPORTS-66) */
    private lastRead: GameState | null = null;
    readonly pace = new TickPace();
    /* sources the player blocked: never opened, only named when their game runs (SETTINGS-75) */
    private blocked: readonly PinnedSource[] = [];
    private lastScanAt = -Infinity;
    private attaching: Promise<void> | null = null;
    private lastAttachError: string | null = null;
    /* whether the notice up now is this scan's "Launch <game> through Mabel" */
    private launchNoticeShown = false;
    /* what the look before this one found started without Mabel */
    private launchSeen: string | null = null;
    /* the notice this scan last put up, so it takes back only that one */
    private said: string | null = null;
    private enrichInterval = { gameId: '', ms: ENRICH_SCAN_INTERVAL_MS };
    private readonly myUid = process.getuid ? process.getuid() : -1;
    /* each program is asked once while it runs (OSPROC-18) */
    private readonly looked = new PidMatchCache({
        match: (pid, sources) => matchPluginForPid(pid, sources, this.host.hashes),
        identity: pid => this.identityOf(pid),
        mayMapImages: mayMapImagesOf,
    });

    constructor(
        private readonly daemon: Pick<
            MabelDaemon,
            | 'activeGame'
            | 'hasIpcBridge'
            | 'hasUnintroducedWrapper'
            | 'launchWrappers'
            | 'reportUnsupported'
        >,
        private plugins: readonly PinnedSource[],
        private readonly host: {
            /** A game's title, as the player knows it (its plugin's manifest). */
            titleOf: (gameId: string) => string;
            /** why the block file can't be used, said instead of "blocked" (SETTINGS-78) */
            blocksProblem?: () => string | null;
            /** Where attach notices go (the mabel command's stdout). */
            log: (line: string) => void;
            /** the sha1s of the game images emulators run, checked against their pins */
            hashes: ImageHashes;
            /** Steam's libraries on this PC, for a Windows game's path (SHELL-73) */
            steamLibraries: () => readonly string[];
            /** the one door to a plugin's code, awaited before a game's memory is opened */
            opener: PluginOpener;
        },
        private readonly readStat: ReadProcStat = readProcStat,
    ) {}

    /** The memory sources it may attach with (the cog's switches changed); drops a session whose
     * source was switched off. */
    setPlugins(plugins: readonly PinnedSource[]): void {
        this.plugins = plugins;
        if (this.plugin && !plugins.includes(this.plugin)) this.close();
    }

    /** The sources left out because the player blocked their game. */
    setBlocked(blocked: readonly PinnedSource[]): void {
        this.blocked = blocked;
    }

    close(): void {
        if (this.session) {
            try {
                this.session.close();
            } catch {
                /* Recovered: the game already exited; its memory file is gone with it. */
            }
            this.session = null;
        }
        this.lastRead = null;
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
        if (this.daemon.activeGame() !== null) {
            this.launchSeen = null;
            return;
        }
        const now = monotonicMs();
        if (now - this.lastScanAt < SCAN_INTERVAL_MS) return;
        this.lastScanAt = now;
        let found: UnreadGame | null;
        try {
            found = this.seenTwice(this.unreadGame());
        } catch (e) {
            /* Reported: a timer's throw would stop the daemon: say so, rather than leave an old notice up */
            const message = logIfNew(this.lastAttachError, 'Process scan failed', e);
            this.lastAttachError = message;
            this.say(`Mabel couldn't check the running games: ${message}`);
            return;
        }
        if (!bridge) {
            this.launchNoticeShown = found?.kind === 'not-launched';
            this.sayUnread(found);
            return;
        }
        /* a wrapper from before `bridge:hello` may have launched it: unknown, so not claimed */
        if (found?.kind === 'not-launched' && !this.daemon.hasUnintroducedWrapper()) {
            this.launchNoticeShown = true;
            this.say(found.notice);
        } else if (this.launchNoticeShown) {
            /* its own notice, gone stale (the game was relaunched through a wrapper); a
             * wrapper's own reports are left alone */
            this.launchNoticeShown = false;
            this.say(null);
        }
    }

    /* A game started without Mabel is said only once two looks in a row find it (SETTINGS-915): one
     * starting through Mabel is there before its wrapper has connected, and one closing outlives it */
    private seenTwice(found: UnreadGame | null): UnreadGame | null {
        const before = this.launchSeen;
        this.launchSeen = found?.kind === 'not-launched' ? found.notice : null;
        return this.launchSeen === null || this.launchSeen === before ? found : null;
    }

    /* what the scan found, or nothing; a known game in an unchecked version says which (SHELL-37) */
    private sayUnread(found: UnreadGame | null): void {
        this.say(found?.notice ?? null, found?.found);
    }

    /* Its own notice only: taking it back never takes down another reader's, which this scan
     * repeats every second or so (SHELL-37) */
    private say(notice: string | null, found?: FoundVersion): void {
        if (notice !== null) {
            this.said = notice;
            if (found) this.daemon.reportUnsupported(notice, undefined, found);
            else this.daemon.reportUnsupported(notice);
        } else if (this.said !== null) {
            const mine = this.said;
            this.said = null;
            this.daemon.reportUnsupported(null, mine);
        }
    }

    /** The wrapper's state, with what an older wrapper omits filled from a direct read. */
    enrich(gameId: string, state: GameState): GameState {
        const mayOmit = this.plugins.find(p => p.gameId === gameId)?.wrapperMayOmit ?? {};
        if (!bridgeStateNeedsEnrich(state, mayOmit).any) return state;
        try {
            this.ensureSessionFor(gameId);
        } catch (e) {
            /* Recovered: descent couldn't be proved (wrapperOf threw): read nothing, keep the wrapper's state */
            this.lastAttachError = logIfNew(this.lastAttachError, 'Direct attach failed', e);
            this.close();
            return state;
        }
        if (this.session && this.plugin?.gameId === gameId) {
            const { session } = this;
            if (this.pace.restMs() === 0) this.lastRead = this.pace.run(() => session.poll());
            if (this.lastRead) return enrichBridgeState(state, this.lastRead, mayOmit);
        }
        return state;
    }

    /* The first game found that can't be read, and why: launched outside Mabel, or a build
     * no plugin reads. Games a connected wrapper launched are its own to report. */
    private unreadGame(): UnreadGame | null {
        const wrappers = this.daemon.launchWrappers();
        let unsupported: string | null = null;
        let unsupportedFound: FoundVersion | undefined;
        const own = this.ownProcessIds();
        this.looked.keepOnly(new Set(own));
        for (const pid of own) {
            if (wrapperOf(pid, wrappers, this.readStat) !== null) continue;
            const matched = this.looked.matchFor('live', pid, this.plugins);
            /* its path is refused (SETTINGS-530): a notice from its command line, never opened;
             * one unreadable for another reason is skipped */
            if (matched.kind !== 'matched') {
                const notice = this.noticeWhenUnmatched(matched.kind, pid);
                if (notice) return notice;
                continue;
            }
            const {
                plugin,
                console: emulated,
                unsupportedDetail,
                unsupportedVersion,
                refused,
                refusedProgram,
            } = matched.match;
            /* never read (SETTINGS-104, 105): named, never opened; the scan goes on to the rest */
            if (refused) {
                if (refusedProgram !== undefined) {
                    logRefused(refusedProgram);
                    unsupported ??= neverReadNotice(refusedProgram);
                }
                continue;
            }
            if (plugin) {
                const title = this.host.titleOf(plugin.gameId);
                return {
                    kind: 'not-launched',
                    notice: launchThroughMabel(title, emulated?.platform.launcherHint),
                };
            }
            if (unsupported === null && unsupportedDetail !== undefined) {
                unsupported = unsupportedDetail;
                unsupportedFound = unsupportedVersion;
            }
            /* a blocked game is named, never opened (SETTINGS-75) */
            const blocked = this.blockedGameOf(pid);
            if (blocked) return this.blockedNotice(blocked);
        }
        if (unsupported === null) return null;
        return {
            kind: 'unsupported',
            notice: unsupported,
            ...(unsupportedFound ? { found: unsupportedFound } : {}),
        };
    }

    /* the two cheap reads that tell one run of a program from another */
    private identityOf(pid: number): PidIdentity | null {
        const startTime = this.readStat(pid)?.startTime;
        if (startTime === undefined) return null;
        try {
            return { startTime, exePath: processesOf(currentOs()).exePath(pid) };
        } catch {
            /* Recovered: a link the system refuses, or one that exited, isn't remembered: the program is asked in full. */
            return null;
        }
    }

    private blockedGameOf(pid: number): PinnedSource | undefined {
        const matched = this.looked.matchFor('blocked', pid, this.blocked);
        return matched.kind === 'matched' ? matched.match.plugin : undefined;
    }

    private blockedNotice(blocked: PinnedSource): UnreadGame {
        return {
            kind: 'unsupported',
            notice: notReadNotice(
                this.host.titleOf(blocked.gameId),
                this.host.blocksProblem?.() ?? null,
            ),
        };
    }

    /* A process with no match: refused, its command line may give a notice; unreadable for another
     * reason, it says nothing. */
    private noticeWhenUnmatched(
        kind: 'path-refused' | 'unreadable',
        pid: number,
    ): UnreadGame | null {
        return kind === 'path-refused' ? this.noticeFromCommandLine(pid) : null;
    }

    /* an emulator's game (SETTINGS-532), a Windows game under Proton (SHELL-73), or a Linux one
     * (SETTINGS-910) */
    private namedByCommandLine(pid: number, among: readonly PinnedSource[]): NoticeGame | null {
        return (
            gameOnCommandLine(pid, among, this.host.hashes) ??
            windowsGameOnCommandLine(pid, among, this.host) ??
            linuxGameOnCommandLine(pid, among, this.host.hashes)
        );
    }

    /* A process whose path the system refuses (SETTINGS-530, 532, 533, SHELL-73): only its command line says
     * what it runs, and only for a notice: a game a plugin reads, or a blocked one. Nothing of it
     * is opened or kept. */
    private noticeFromCommandLine(pid: number): UnreadGame | null {
        const live = this.namedByCommandLine(pid, this.plugins);
        if (live) {
            if (this.runsUnderWrapper(pid)) return null;
            return {
                kind: 'not-launched',
                notice: launchThroughMabel(
                    this.host.titleOf(live.plugin.gameId),
                    live.launcherHint,
                ),
            };
        }
        const blocked = this.namedByCommandLine(pid, this.blocked);
        return blocked ? this.blockedNotice(blocked.plugin) : null;
    }

    /* Whether a connected wrapper launched the same command: an AppImage's runtime leaves a second
     * process, outside the wrapper's tree, with the command line it was started by (SETTINGS-913). The
     * game's own can differ from it (a script inside started it), so the wrapper's is asked too. */
    private runsUnderWrapper(pid: number): boolean {
        const wrappers = this.daemon.launchWrappers();
        if (wrappers.length === 0) return false;
        const processes = processesOf(currentOs());
        const command = processes.commandLine(pid);
        const given = wrappers.some(
            wrapper =>
                this.readStat(wrapper.pid)?.startTime === wrapper.startTime &&
                wasGiven(processes.commandLine(wrapper.pid), command),
        );
        if (given) return true;
        const same = command.join('\0');
        return this.ownProcessIds().some(
            id =>
                processes.commandLine(id).join('\0') === same &&
                wrapperOf(id, wrappers, this.readStat) !== null,
        );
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
        /* the plugin's open is awaited, so one attach at a time: the session is there from a later poll */
        if (this.attaching) return;
        const now = monotonicMs();
        if (now - this.lastScanAt < this.enrichInterval.ms) return;
        this.lastScanAt = now;
        if (this.session) this.close();
        this.attaching = this.tryAttach(gameId)
            .then(attached => {
                this.enrichInterval.ms = attached
                    ? ENRICH_SCAN_INTERVAL_MS
                    : Math.min(this.enrichInterval.ms * 2, ENRICH_MAX_INTERVAL_MS);
            })
            .finally(() => {
                this.attaching = null;
            });
    }

    /* never rejects: a failure is logged once and counts as no attach */
    private async tryAttach(gameId: string): Promise<boolean> {
        try {
            const wrappers = this.daemon.launchWrappers();
            for (const pid of this.ownProcessIds()) {
                /* only what a connected wrapper launched; anything else is never opened */
                if (wrapperOf(pid, wrappers, this.readStat) === null) continue;
                if (await this.attachTo(pid, gameId)) return true;
            }
        } catch (e) {
            /* Recovered: usually a plugin bug in createSession; retried every scan, so log each new one once. */
            this.lastAttachError = logIfNew(this.lastAttachError, 'Direct attach failed', e);
        }
        return false;
    }

    /** Process ids owned by this user, excluding Mabel's own processes and kernel threads. */
    private ownProcessIds(): number[] {
        const processes = processesOf(currentOs());
        return processes.listPids().flatMap(pid => {
            if (pid === process.pid || pid <= 2) return [];
            try {
                if (this.myUid >= 0 && processes.ownerUid(pid) !== this.myUid) return [];
            } catch {
                /* Recovered: the process exited between listing and stat. */
                return [];
            }
            if (isMabelProcess(processes.commandLine(pid), process.argv[1])) return [];
            return [pid];
        });
    }

    /** Whether it attached to `pid`, a descendant of a connected wrapper, as `gameId`. */
    private async attachTo(pid: number, gameId: string): Promise<boolean> {
        const matched = matchPluginForPid(pid, this.plugins, this.host.hashes);
        /* its path is refused (SETTINGS-531): never opened */
        if (matched.kind !== 'matched') return false;
        const { plugin, peExePath, console: emulated } = matched.match;
        if (plugin?.gameId !== gameId || waitsToRestart(plugin)) return false;
        const startTime = this.readStat(pid)?.startTime;
        if (startTime === undefined) return false;
        /* the plugin is opened before the game's memory, then the gate and the process are asked
         * again (PLUGINLOAD-04) */
        const step = await openStep(this.host.opener, plugin, {
            stillAllowed: () =>
                this.plugins.includes(plugin) &&
                !waitsToRestart(plugin) &&
                wrapperOf(pid, this.daemon.launchWrappers(), this.readStat) !== null,
            stillTheSame: () => this.readStat(pid)?.startTime === startTime,
        });
        if (step !== 'ready') return false;
        return afterOpen(LOOP_TASK.processScan, () =>
            this.readOpened({ pid, startTime }, plugin, peExePath, emulated),
        );
    }

    /* what follows the open: the process's memory, then the plugin's session on it */
    private readOpened(
        { pid, startTime }: { pid: number; startTime: string },
        plugin: PinnedSource,
        peExePath: string | undefined,
        emulated: Parameters<typeof openPluginSession>[2],
    ): boolean {
        /* a plugin by game's file is opened after the open step, and the gate asked again (GAMECODE-12) */
        if (
            !openedFirst(
                plugin,
                line => this.host.log(line),
                () => this.plugins.includes(plugin),
            )
        )
            return false;
        const reader = processesOf(currentOs()).openMemory(pid, peExePath);
        if ('refused' in reader) return false;
        let created: ReturnType<typeof openPluginSession>;
        try {
            created = openPluginSession(plugin, reader, emulated);
        } catch (e) {
            /* Recovered: one process that matched but can't be read (an emulator's RAM not found, or found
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
