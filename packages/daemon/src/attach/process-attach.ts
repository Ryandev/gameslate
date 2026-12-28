import {
    monotonicMs,
    PLATFORMS,
    processesOf,
    processMemoryOf,
    RamNotFoundError,
    sessionOn,
    type ConsoleImage,
    type ConsoleMemory,
    type Os,
    type OpenRefused,
    type Platform,
    type ProcessEntry,
    type ProcessMemory,
} from '@gameslate/sources';
import { isNeverRead, type ProblemRecord } from '@gameslate/sdk';
import type { PluginSession } from '@gameslate/sdk/plugin';
import type { PinnedSource } from '../config/build-pins.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import { daemonLoop } from '../loop-watch.js';
import { logRefused } from './never-read.js';
import type { FoundVersion } from '../unsupported-version.js';
import { matchConsole, type PluginMatch } from './process-match.js';
import type { ReadingNow } from './reading-now.js';
import { waitsToRestart } from './restart-wait.js';
import type { GameSlateDaemon } from '../server.js';

/*
 * The daemon's own reader on Windows (docs/specs/windows-memory.md): the named disc's game read
 * straight from a running emulator's memory, as the launch wrapper reads /proc/<pid>/mem on Linux.
 * Only known emulators are opened here, with read and query rights (WINMEM-02; a listed PC game
 * is read by program-attach.ts, after the player's yes); the console's RAM is
 * found by its platform's own search (WINMEM-04). It is the only emulator reader the daemon runs there:
 * RetroArch's network commands don't start on Windows (WINMEM-12).
 */

/** How often a game is looked for while nothing streams (NETCMD's rate). */
export const PROCESS_LOOK_MS = 1200;
/* samples in a row that may fail before the game is taken as stopped (NETCMD-14's count) */
const FAILED_SAMPLES = 3;

/** An emulator open for reading: its memory, whether it still runs, and its handle's close. */
export interface OpenEmulator extends ProcessMemory {
    readonly pid: number;
    running(): boolean;
    close(): void;
}

/** The disc to read, or why there is none, for the screens. `whenEmulatorRuns` marks a plain
 * "no disc" notice, said only while an emulator runs (DISC-20); any other notice is about a disc
 * that was found, or named, and is said at once (DISC-21). */
export type DiscAnswer = { path: string } | { notice: string; whenEmulatorRuns?: true };

/** The running emulators, and opening one (windows-memory.ts; a fake in tests). */
export interface EmulatorAccess {
    list(): ProcessEntry[];
    open(entry: ProcessEntry): OpenEmulator | OpenRefused;
    /** what the player is told about a refusal that isn't `gone`, in the OS's own words */
    refusalText(entry: ProcessEntry, refusal: OpenRefused): string;
}

/** The emulators the OS's process view lists (known ones only, never this process), opened by
 * id for reading (OSPROC-06). Binds the OS now, so a Windows zip without koffi.node stops GameSlate
 * as it starts the reader, naming the file (WINMEM-09, OSPROC-07), not at a first look that may
 * never come. */
export function osEmulators(os: Os): EmulatorAccess {
    /* bound now, so a zip without koffi.node stops GameSlate as it starts the reader, naming the
     * file (WINMEM-09, OSPROC-07), not at the first look that may never come */
    os.bind();
    const processes = processesOf(os);
    return {
        list: () => processes.emulators(),
        refusalText: (entry, refusal) => os.refusalText(entry.exeName, refusal),
        open: entry => {
            const reader = processes.openMemory(entry.pid);
            if ('refused' in reader) return reader;
            return {
                pid: reader.pid,
                ...processMemoryOf(reader),
                running: () => reader.running(),
                close: () => reader.close(),
            };
        },
    };
}

type Daemon = Pick<
    GameSlateDaemon,
    | 'hasIpcBridge'
    | 'hasUnintroducedWrapper'
    | 'reportUnsupported'
    | 'ingestGameState'
    | 'readerMayRead'
    | 'ingestGameStopped'
> & { readingNow: Pick<ReadingNow, 'begin' | 'end'> };

interface Streaming {
    plugin: PinnedSource;
    session: PluginSession;
    emulator: OpenEmulator;
    exeName: string;
    failures: number;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class ProcessAttach {
    private streamingNow: Streaming | null = null;
    private readonly opened = new Map<number, OpenEmulator>();
    private lookedAt = -Infinity;
    private notice: string | null = null;
    private noticeFound = false;
    private lastLogged: string | null = null;

    constructor(
        private readonly daemon: Daemon,
        private plugins: readonly PinnedSource[],
        private readonly host: {
            /** the disc to read: the player's (GAMESLATE_DISC), or the one found by itself; else
             * why there's none, for the screens (DISC-02, 03) */
            disc: () => DiscAnswer;
            hashes: ImageHashes;
            emulators: EmulatorAccess;
            log: (line: string) => void;
            now?: () => number;
            platforms?: readonly Platform[];
            /** a game that couldn't be read, as a problem record (REPORTS-19) */
            onProblem?: (record: ProblemRecord) => void;
        },
    ) {}

    /** Whether it streams a game now. */
    get streaming(): boolean {
        return this.streamingNow !== null;
    }

    /** The sources it may read with (the cog's switches); stops one switched off. */
    setPlugins(plugins: readonly PinnedSource[]): void {
        this.plugins = plugins;
        const s = this.streamingNow;
        if (s && !plugins.includes(s.plugin)) this.stop('stopped');
    }

    /** Stops reading when a launch wrapper connects: its game is its own. */
    wrapperConnected(): void {
        this.stop('handed-over');
    }

    /** One step: a sample while a game streams, else a look for one. */
    tick(): void {
        if (this.daemon.hasIpcBridge() || this.daemon.hasUnintroducedWrapper()) {
            return this.stop('handed-over');
        }
        if (this.streamingNow) return this.sample(this.streamingNow);
        if (this.now() - this.lookedAt < PROCESS_LOOK_MS) return;
        this.lookedAt = this.now();
        this.look();
    }

    close(): void {
        this.stop('stopped');
        this.closeOpened(new Set());
        this.say(null);
    }

    private now(): number {
        return (this.host.now ?? monotonicMs)();
    }

    /* Identifies the disc, then looks for its game in each running emulator. */
    private look(): void {
        const disc = this.host.disc();
        if ('notice' in disc) {
            this.closeOpened(new Set());
            const wanted = !disc.whenEmulatorRuns || this.runningEmulators().length > 0;
            return this.say(wanted ? disc.notice : null);
        }
        const match = matchConsole(
            { args: [disc.path] },
            this.plugins,
            this.host.platforms ?? PLATFORMS,
            this.host.hashes,
        );
        const image = match?.console;
        const plugin = match?.plugin;
        if (!plugin || !image) {
            this.closeOpened(new Set());
            this.recordUnread(match);
            return this.sayUnmatched(match);
        }
        const running = this.runningEmulators();
        this.closeOpened(new Set(running.map(e => e.pid)));
        if (waitsToRestart(plugin)) return;
        let detail: string | null = null;
        for (const entry of running) {
            const found = this.lookIn(entry, image, plugin, disc.path);
            if (found === 'streaming') return;
            if (found) detail ??= found.notice;
        }
        this.say(detail);
    }

    /* never read (SETTINGS-104): not opened, not recorded; the rest are looked in */
    private runningEmulators(): ProcessEntry[] {
        return this.host.emulators.list().filter(entry => {
            if (!isNeverRead(entry.exeName)) return true;
            logRefused(entry.exeName);
            return false;
        });
    }

    /* Looks for the game in one emulator: streaming once found, else what the player is told
     * about it (null for nothing: still searching, or not this emulator's game). */
    private lookIn(
        entry: ProcessEntry,
        image: ConsoleImage,
        plugin: PinnedSource,
        disc: string,
    ): 'streaming' | { notice: string } | null {
        const emulator = this.openOrRefuse(entry, plugin.gameId);
        if (emulator === null) return null;
        if (typeof emulator === 'string') return { notice: emulator };
        let memory: ConsoleMemory | null;
        try {
            memory = image.attach(emulator, [disc], {
                memPath: `win32:${entry.pid}`,
                readThroughMemory: true,
            });
        } catch (e) {
            /* Recovered: an emulator running something else: the named disc is the player's choice, not
             * what this emulator was started with, so its absence is quiet (WINMEM-05) */
            if (e instanceof RamNotFoundError) return null;
            this.record('attach-failed', image.platform.id);
            return { notice: `${plugin.gameId} in ${entry.exeName}: ${messageOf(e)}` };
        }
        /* still searching, or the game hasn't booted */
        if (!memory) return null;
        /* no answer is asked of these readers yet: they read nothing (SETTINGS-120) */
        if (!this.daemon.readerMayRead(plugin.gameId)) return null;
        const session = sessionOn(plugin, memory);
        if (!session) return null;
        this.streamingNow = { plugin, session, emulator, exeName: entry.exeName, failures: 0 };
        this.closeOpened(new Set([entry.pid]));
        this.say(null);
        this.daemon.readingNow.begin(plugin.gameId, {
            program: entry.exeName,
            pid: entry.pid,
            buildId: image.buildId,
            how: "emulator's memory",
        });
        this.host.log(`Reading ${plugin.gameId} in ${entry.exeName} (PID ${entry.pid})`);
        return 'streaming';
    }

    /* The emulator's process open for reading, or what the player is told when Windows refused. */
    private openOrRefuse(entry: ProcessEntry, gameId: string): OpenEmulator | string | null {
        const known = this.opened.get(entry.pid);
        if (known) return known;
        const opened = this.host.emulators.open(entry);
        if ('refused' in opened) {
            /* gone between the list and the open: nothing to say */
            if (opened.refused === 'gone') return null;
            const said = `${gameId}: ${this.host.emulators.refusalText(entry, opened)}`;
            if (opened.refused !== 'access-denied') this.record('attach-failed', undefined);
            return said;
        }
        this.opened.set(entry.pid, opened);
        return opened;
    }

    /* Closes every open emulator but those in `keep` (still running, still searched). */
    private closeOpened(keep: ReadonlySet<number>): void {
        for (const [pid, emulator] of this.opened) {
            if (keep.has(pid) || this.streamingNow?.emulator === emulator) continue;
            this.opened.delete(pid);
            emulator.close();
        }
    }

    /* REPORTS-19: the reason is the branch that gave up, never the detail text */
    private recordUnread(match: PluginMatch | null): void {
        if (match === null) return this.record('no-plugin', undefined);
        const reason = match.unsupportedReason;
        if (reason === undefined || reason === 'checking') return;
        this.record(reason, match.platformId);
    }

    private record(
        reason: Extract<ProblemRecord, { source: 'reader' }>['reason'],
        consoleId: string | undefined,
    ): void {
        this.host.onProblem?.({
            source: 'reader',
            kind: 'game-not-identified',
            reason,
            ...(consoleId === undefined ? {} : { console: consoleId }),
        });
    }

    private sample(s: Streaming): void {
        if (!s.emulator.running()) {
            this.host.log(`${s.plugin.gameId}: ${s.exeName} exited`);
            return this.stop('stopped');
        }
        let state: ReturnType<PluginSession['poll']>;
        try {
            state = s.session.poll();
        } catch (e) {
            /* Recovered: a failed read is logged once and counted; the attach stops after enough
             * failures in a row */
            this.logOnce(`Reading ${s.plugin.gameId} in ${s.exeName} failed: ${messageOf(e)}`);
            if (++s.failures >= FAILED_SAMPLES) this.stop('stopped');
            return;
        }
        s.failures = 0;
        if (state) {
            this.daemon.ingestGameState(
                s.plugin.gameId,
                s.plugin.stateSchemaVersion,
                s.plugin.capabilities,
                state,
            );
        }
    }

    private stop(why: 'stopped' | 'handed-over'): void {
        const s = this.streamingNow;
        if (!s) return;
        this.streamingNow = null;
        this.daemon.readingNow.end(s.plugin.gameId);
        this.lookedAt = this.now();
        this.opened.delete(s.emulator.pid);
        try {
            s.session.close();
        } finally {
            s.emulator.close();
            if (why === 'stopped') this.daemon.ingestGameStopped(s.plugin.gameId);
        }
    }

    /* what the match says of a game it didn't read: the line, and the game and build id (SHELL-37) */
    private sayUnmatched(match: PluginMatch | null): void {
        /* "We found <game>" only while an emulator runs: the named disc alone finds nothing, and at
         * start-up or after quitting it would fill the page with a game that isn't running (SHELL-33) */
        const found =
            match?.unsupportedVersion && this.runningEmulators().length > 0
                ? match.unsupportedVersion
                : undefined;
        this.say(match?.unsupportedDetail ?? null, found);
    }

    /* Its own notice only: clearing never takes down another reader's. */
    private say(detail: string | null, found?: FoundVersion): void {
        if (detail === this.notice && (found !== undefined) === this.noticeFound) return;
        this.notice = detail;
        this.noticeFound = found !== undefined;
        if (found) this.daemon.reportUnsupported(detail, undefined, found);
        else this.daemon.reportUnsupported(detail);
    }

    private logOnce(line: string): void {
        if (line === this.lastLogged) return;
        this.lastLogged = line;
        this.host.log(line);
    }
}

/** Runs `attach` every `intervalMs`; returns the stop. */
export function runProcessAttach(
    attach: Pick<ProcessAttach, 'tick' | 'close'>,
    intervalMs: number,
    log: (line: string) => void = line => console.error(line),
    what: { said: string; label: string } = {
        said: "the emulator's memory",
        label: 'emulator memory read',
    },
): () => void {
    /* the same failure recurs at every look: said once, and again only when it changes */
    let last: string | null = null;
    const timer = setInterval(() => {
        try {
            daemonLoop.run(what.label, () => attach.tick());
            last = null;
        } catch (e) {
            /* Reported: any failure of the whole tick (a memory read, or a bug in it) is logged once
             * per distinct message; the next tick tries again */
            const line = `Reading ${what.said}: ${messageOf(e)}`;
            if (line !== last) log(line);
            last = line;
        }
    }, intervalMs);
    return () => {
        clearInterval(timer);
        attach.close();
    };
}
