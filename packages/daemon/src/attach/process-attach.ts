import {
    monotonicMs,
    PLATFORMS,
    sessionOn,
    type ConsoleImage,
    type ConsoleMemory,
    type OpenRefused,
    type Platform,
    type ProcessEntry,
    type ReadingSession,
} from '@mabelguide/sources';
import { isNeverRead, type ProblemRecord } from '@mabelguide/sdk';
import type { PinnedSource } from '../config/build-pins.js';
import { openedFirst } from './open-first.js';
import { isPlainWindowsPath } from '../game-folders/windows-rule.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import { lookForRam } from './emulator-ram.js';
import { recordReader, recordUnread } from './reader-problem.js';
import { logRefused } from './never-read.js';
import type { FoundVersion } from '../unsupported-version.js';
import { matchConsole, type PluginMatch } from './process-match.js';
import type { RunIdentity } from './consent-view.js';
import { EmulatorQuestion, type EmulatorDesk } from './emulator-question.js';
import type { EmulatorAccess, OpenEmulator } from './emulator-access.js';
import type { ReadingNow } from './reading-now.js';
import { waitsToRestart } from './restart-wait.js';
import { afterOpen, openStep } from './open-step.js';
import { LOOP_TASK } from '../loop-watch.js';
import { messageOf } from './run-process-attach.js';
import type { PluginOpener } from '../plugins/plugin-opener.js';
import type { MabelDaemon } from '../server.js';

/*
 * The daemon's own reader on Windows (docs/specs/windows-memory.md): the named disc's game read
 * straight from a running emulator's memory, as the launch wrapper reads /proc/<pid>/mem on Linux.
 * Only known emulators are opened here, with read and query rights (WINMEM-02; a listed PC game
 * is read by program-attach.ts), and only once the player has allowed the disc's build
 * (SETTINGS-120): until then an emulator is only listed and told apart. The console's RAM is
 * found by its platform's own search (WINMEM-04). It is the only emulator reader the daemon runs there:
 * RetroArch's network commands don't start on Windows (WINMEM-12).
 */

/** How often a game is looked for while nothing streams (NETCMD's rate). */
export const PROCESS_LOOK_MS = 1200;
/* samples in a row that may fail before the game is taken as stopped (NETCMD-14's count) */
const FAILED_SAMPLES = 3;

/** The disc to read, or why there is none, for the screens. `whenEmulatorRuns` marks a plain
 * "no disc" notice, said only while an emulator runs (DISC-20); any other notice is about a disc
 * that was found, or named, and is said at once (DISC-21). */
export type DiscAnswer = { path: string } | { notice: string; whenEmulatorRuns?: true };

type Daemon = Pick<
    MabelDaemon,
    | 'hasIpcBridge'
    | 'hasUnintroducedWrapper'
    | 'reportUnsupported'
    | 'ingestGameState'
    | 'ingestGameStopped'
> & { readingNow: Pick<ReadingNow, 'begin' | 'end'> };

/* the disc's game a look is about */
interface DiscGame {
    image: ConsoleImage;
    plugin: PinnedSource;
    disc: string;
}

interface Streaming {
    plugin: PinnedSource;
    session: ReadingSession;
    emulator: OpenEmulator;
    run: RunIdentity;
    exeName: string;
    failures: number;
}

export class ProcessAttach {
    private streamingNow: Streaming | null = null;
    private readonly opened = new Map<number, OpenEmulator>();
    private lookedAt = -Infinity;
    private looking = false;
    private notice: string | null = null;
    private noticeFound = false;
    private lastLogged: string | null = null;
    private readonly question: EmulatorQuestion;
    /* the blocked games' sources: their disc is known, and their emulator never opened */
    private blocked: readonly PinnedSource[] = [];
    /* the game the open emulators are searched for */
    private searched: { plugin: PinnedSource; buildId: string } | null = null;

    constructor(
        private readonly daemon: Daemon,
        private readonly desk: EmulatorDesk,
        private plugins: readonly PinnedSource[],
        private readonly host: {
            /** the disc to read: the player's (MABEL_DISC), or the one found by itself; else
             * why there's none, for the screens (DISC-02, 03) */
            disc: () => DiscAnswer;
            hashes: ImageHashes;
            /** why a file every reader depends on can't be used, or null (SETTINGS-367) */
            problem: () => string | null;
            emulators: EmulatorAccess;
            /** the one door to a plugin's code, awaited before an emulator's memory is opened */
            opener: PluginOpener;
            log: (line: string) => void;
            now?: () => number;
            platforms?: readonly Platform[];
            /** a game that couldn't be read, as a problem record (REPORTS-19) */
            onProblem?: (record: ProblemRecord) => void;
        },
    ) {
        this.question = new EmulatorQuestion(desk, host.problem);
    }

    /** Whether it streams a game now. */
    get streaming(): boolean {
        return this.streamingNow !== null;
    }

    /** The sources it may read with (the cog's switches); stops one switched off. */
    setPlugins(plugins: readonly PinnedSource[], blocked: readonly PinnedSource[] = []): void {
        this.plugins = plugins;
        this.blocked = blocked;
        const s = this.streamingNow;
        if (s && !plugins.includes(s.plugin)) this.stop('stopped');
        this.answersChanged();
    }

    /** The desk took the answer away for `gameId` (Forget, Never, Block, a pause): its session
     * closes now, not at the next sample (SETTINGS-121). */
    unread(gameId: string): void {
        if (this.streamingNow?.plugin.gameId === gameId) this.stop('unread');
    }

    /** An answer, a block or the plugins changed: the emulators being searched for a game that may
     * not be read any more close now, not at the next look (SETTINGS-120). */
    answersChanged(): void {
        if (this.searched === null || this.opened.size === 0) return;
        const { plugin, buildId } = this.searched;
        if (!this.mayLook(plugin, buildId)) this.closeOpened(new Set());
    }

    /** Stops reading, and searching, when a launch wrapper connects: its game is its own. */
    wrapperConnected(): void {
        this.stop('handed-over');
        this.closeOpened(new Set());
        this.question.handedOver();
    }

    /** One step: a sample while a game streams, else a look for one. */
    async tick(): Promise<void> {
        if (this.daemon.hasIpcBridge() || this.daemon.hasUnintroducedWrapper()) {
            return this.wrapperConnected();
        }
        if (this.streamingNow) return this.sample(this.streamingNow);
        /* a look awaits the plugin's open: a tick that comes meanwhile does nothing */
        if (this.looking || this.now() - this.lookedAt < PROCESS_LOOK_MS) return;
        this.lookedAt = this.now();
        this.looking = true;
        try {
            await this.look();
        } finally {
            this.looking = false;
        }
    }

    close(): void {
        this.stop('stopped');
        this.nothingToAsk();
        this.say(null);
    }

    private now(): number {
        return (this.host.now ?? monotonicMs)();
    }

    private mayLook(plugin: PinnedSource, buildId: string): boolean {
        return this.plugins.includes(plugin) && this.question.mayLook(plugin.gameId, buildId);
    }

    /* Identifies the disc, then looks for its game in each running emulator. */
    private async look(): Promise<void> {
        const disc = this.host.disc();
        if ('notice' in disc) {
            this.nothingToAsk();
            const wanted = !disc.whenEmulatorRuns || this.runningEmulators().length > 0;
            return this.say(wanted ? disc.notice : null);
        }
        const match = matchConsole(
            { args: [disc.path] },
            [...this.plugins, ...this.blocked],
            this.host.platforms ?? PLATFORMS,
            this.host.hashes,
        );
        const image = match?.console;
        const plugin = match?.plugin;
        if (!plugin || !image) {
            this.nothingToAsk();
            recordUnread(this.host.onProblem, match);
            return this.sayUnmatched(match);
        }
        const running = this.runningEmulators();
        const pids = new Set(running.map(e => e.pid));
        /* not allowed (any more): nothing is held open while the player is asked */
        const mayLook = this.mayLook(plugin, image.buildId);
        this.searched = mayLook ? { plugin, buildId: image.buildId } : null;
        this.closeOpened(mayLook ? pids : new Set());
        this.endStaleQuestion(plugin.gameId, image.buildId, pids);
        if (waitsToRestart(plugin)) return;
        const emulators = this.askedFirst(running);
        const game = { image, plugin, disc: disc.path };
        if (mayLook) await this.lookInEach(emulators, game);
        else this.say(this.askAbout(emulators, game));
    }

    /* the emulator asked about left, or the disc is another's: the question goes */
    private endStaleQuestion(gameId: string, buildId: string, running: ReadonlySet<number>): void {
        const about = this.question.about;
        if (about?.pid == null) return;
        const still = about.gameId === gameId && about.buildId === buildId;
        if (!still || !running.has(about.pid)) this.question.ended();
    }

    /* the game isn't allowed: one question for it, about the first emulator Windows tells apart,
     * however many run. Returns what the screens say */
    private askAbout(
        running: readonly ProcessEntry[],
        { image: { buildId }, plugin: { gameId } }: DiscGame,
    ): string | null {
        let refused: string | null = null;
        for (const entry of running) {
            const run = this.runOf(entry, gameId, buildId);
            if (run === null) continue;
            if (!('notice' in run)) {
                this.question.ask(run, entry.exeName);
                return this.question.notReadAsked(gameId, buildId);
            }
            refused ??= run.notice;
        }
        /* a blocked game is said to be blocked before anything about its emulator */
        return refused === null ? null : (this.question.notReadUnasked(gameId, buildId) ?? refused);
    }

    /* the game is allowed: looks for it in each emulator, until it streams */
    private async lookInEach(running: readonly ProcessEntry[], game: DiscGame): Promise<void> {
        const { gameId } = game.plugin;
        const { buildId } = game.image;
        let detail: string | null = null;
        for (const entry of running) {
            const run = this.runOf(entry, gameId, buildId);
            if (run === null) continue;
            if ('notice' in run) {
                detail ??= run.notice;
                continue;
            }
            const found = await this.lookIn(entry, run, game);
            if (found === 'streaming') return;
            if (found) detail ??= found.notice;
        }
        this.say(detail);
    }

    /* no disc to read: no emulator stays open, and no question is left about one */
    private nothingToAsk(): void {
        this.closeOpened(new Set());
        this.question.ended();
    }

    /* the emulator the player is being asked about keeps the question while it runs */
    private askedFirst(running: readonly ProcessEntry[]): ProcessEntry[] {
        const asked = this.question.about?.pid;
        return [...running.filter(e => e.pid === asked), ...running.filter(e => e.pid !== asked)];
    }

    /* which run of the emulator this is, or what the player is told when Windows won't say; null
     * for one that has gone */
    private runOf(
        entry: ProcessEntry,
        gameId: string,
        buildId: string,
    ): RunIdentity | { notice: string } | null {
        const known = this.host.emulators.identify(entry);
        if ('refused' in known) {
            const notice = this.refusedNotice(entry, known, gameId);
            return notice === null ? null : { notice };
        }
        const { startTime } = known;
        /* a file on a share, which no screen can name and no folder rule can judge, is one the
         * question says Mabel can't see (SETTINGS-368) */
        const file = isPlainWindowsPath(known.path) ? known.path : null;
        return { gameId, pid: entry.pid, buildId, startTime, path: file, via: 'emulator-memory' };
    }

    /* what the player is told when Windows refuses an emulator, recorded unless they can put it
     * right (it runs as administrator); null for one that has gone */
    private refusedNotice(
        entry: ProcessEntry,
        refusal: OpenRefused,
        gameId: string,
    ): string | null {
        if (refusal.refused === 'gone') return null;
        if (refusal.refused !== 'access-denied')
            recordReader(this.host.onProblem, 'attach-failed', undefined);
        return `${gameId}: ${this.host.emulators.refusalText(entry, refusal)}`;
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
     * about it (null for nothing: still searching, or not this emulator's game). The emulator is
     * asked what it holds first, which runs none of the plugin's code; only an emulator that holds
     * the game opens the plugin, then the gate and the run are asked again (PLUGINLOAD-04). */
    private async lookIn(
        entry: ProcessEntry,
        run: RunIdentity,
        game: DiscGame,
    ): Promise<'streaming' | { notice: string } | null> {
        const { image, plugin } = game;
        const found = this.findGame(entry, run, game);
        if (found === null || 'notice' in found) return found;
        const allowed = () =>
            this.mayLook(plugin, image.buildId) &&
            !waitsToRestart(plugin) &&
            !(this.daemon.hasIpcBridge() || this.daemon.hasUnintroducedWrapper());
        if (!allowed()) return null;
        const seen: { refusal: OpenRefused | null } = { refusal: null };
        const step = await openStep(this.host.opener, plugin, {
            stillAllowed: () => allowed() && this.desk.mayReadRun(run),
            stillTheSame: () => {
                const now = this.host.emulators.identify(entry);
                if ('refused' in now) seen.refusal = now;
                return !('refused' in now) && now.startTime === run.startTime;
            },
        });
        if (step === 'changed') {
            /* the gate or the run moved on while the plugin opened: the emulator is let go, and a
             * refusal from Windows is said as it is at the first look */
            this.opened.delete(entry.pid);
            found.emulator.close();
            if (seen.refusal === null) return null;
            const notice = this.refusedNotice(entry, seen.refusal, run.gameId);
            return notice === null ? null : { notice };
        }
        if (step !== 'ready') return null;
        return afterOpen(LOOP_TASK.emulatorRead, () => this.startReading(entry, run, game, found));
    }

    /* the emulator's memory, and the game's RAM in it, or what the player is told; no plugin code
     * runs here */
    private findGame(
        entry: ProcessEntry,
        run: RunIdentity,
        game: DiscGame,
    ): { emulator: OpenEmulator; memory: ConsoleMemory } | { notice: string } | null {
        const { image, plugin, disc } = game;
        const emulator = this.openOrRefuse(entry, run);
        if (emulator === null) return null;
        if (typeof emulator === 'string') return { notice: emulator };
        const look = lookForRam(image, emulator, disc, entry.pid);
        if (look.kind === 'elsewhere') {
            /* nothing waits for this game's data any more (FIRSTRUN-22) */
            if (this.question.about?.pid === entry.pid) this.question.ended();
            return null;
        }
        if (look.kind === 'failed') {
            recordReader(this.host.onProblem, 'attach-failed', image.platform.id);
            return { notice: `${plugin.gameId} in ${entry.exeName}: ${messageOf(look.error)}` };
        }
        if (look.kind === 'waiting') return null;
        /* the game is there: the run is the desk's from here, and it answers for exactly it */
        if (!this.question.mayRead(run, entry.exeName)) return null;
        return { emulator, memory: look.memory };
    }

    /* what follows the open: the plugin's session on the memory found */
    private startReading(
        entry: ProcessEntry,
        run: RunIdentity,
        { image, plugin }: DiscGame,
        { emulator, memory }: { emulator: OpenEmulator; memory: ConsoleMemory },
    ): 'streaming' | null {
        /* a plugin by game's file is opened after the open step and only for a game the emulator holds
         * (PLUGINLOAD-04, GAMECODE-12): never for another game or a menu */
        const wanted = () => this.mayLook(plugin, image.buildId);
        if (!openedFirst(plugin, line => this.host.log(line), wanted)) return null;
        const session = sessionOn(plugin, memory);
        if (!session) return null;
        this.streamingNow = { plugin, session, emulator, run, exeName: entry.exeName, failures: 0 };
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
    private openOrRefuse(entry: ProcessEntry, run: RunIdentity): OpenEmulator | string | null {
        const known = this.opened.get(entry.pid);
        if (known) return known;
        const opened = this.host.emulators.open(entry);
        if ('refused' in opened) return this.refusedNotice(entry, opened, run.gameId);
        /* held open, the id can't be used again: the run opened is the run that was asked about */
        const now = this.host.emulators.identify(entry);
        if ('refused' in now || now.startTime !== run.startTime) {
            opened.close();
            return 'refused' in now ? this.refusedNotice(entry, now, run.gameId) : null;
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

    private sample(s: Streaming): void {
        /* the answer, before every sample: a no is never read past (SETTINGS-120) */
        if (!this.desk.mayReadRun(s.run)) return this.stop('unread');
        if (!s.emulator.running()) {
            this.host.log(`${s.plugin.gameId}: ${s.exeName} exited`);
            return this.stop('stopped');
        }
        let state: ReturnType<ReadingSession['poll']>;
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
        /* closed in the emulator, or another loaded: looked for afresh at the next look */
        if (s.session.gone()) return this.stop('stopped');
        if (state) {
            this.daemon.ingestGameState(
                s.plugin.gameId,
                s.plugin.stateSchemaVersion,
                s.plugin.capabilities,
                state,
            );
        }
    }

    /* `unread`: the desk took the yes away, and has told the screens itself (SETTINGS-121) */
    private stop(why: 'stopped' | 'handed-over' | 'unread'): void {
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
        const before = this.notice;
        this.notice = detail;
        this.noticeFound = found !== undefined;
        if (detail === null) this.daemon.reportUnsupported(null, before ?? undefined);
        else if (found) this.daemon.reportUnsupported(detail, undefined, found);
        else this.daemon.reportUnsupported(detail);
    }

    private logOnce(line: string): void {
        if (line === this.lastLogged) return;
        this.lastLogged = line;
        this.host.log(line);
    }
}

export { runProcessAttach } from './run-process-attach.js';
