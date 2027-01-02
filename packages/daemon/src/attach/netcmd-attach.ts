import path from 'node:path';
import {
    type ConsoleImage,
    monotonicMs,
    NETCMD_DEFAULT_PORT,
    NetcmdGameGoneError,
    NetcmdNoRamError,
    type NetcmdMemory,
    type NetcmdSession,
    NetcmdUnansweredError,
    openNetcmdSession,
    type OpenTry,
    openTryOn,
    type Platform,
    PLATFORMS,
} from '@mabelguide/sources';
import type { ProblemRecord } from '@mabelguide/sdk';
import type { PinnedSource } from '../config/build-pins.js';
import { openedFirst } from './open-first.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import { exposedPortWarning, portExposure, type PortExposure } from './netcmd-exposure.js';
import type { FoundVersion } from '../unsupported-version.js';
import { matchConsole, type PluginMatch } from './process-match.js';
import type { RunIdentity } from './consent-view.js';
import { EmulatorQuestion, type EmulatorDesk } from './emulator-question.js';
import type { ReadingNow } from './reading-now.js';
import { waitsToRestart } from './restart-wait.js';
import { afterOpen, openStep } from './open-step.js';
import { TickPace } from './tick-pace.js';
import { LOOP_TASK } from '../loop-watch.js';
import type { PluginOpener } from '../plugins/plugin-opener.js';
import type { MabelDaemon } from '../server.js';
import { guard } from '@mabelguide/sdk';

/*
 * The daemon's own reader for a game in RetroArch, through its network commands on this machine
 * (docs/specs/netcmd.md): no launch wrapper and no /proc, so it works on Windows too. On only
 * when the player names the disc RetroArch runs (NETCMD-11). Until the player has allowed the
 * disc's build, RetroArch is asked its version and nothing else (SETTINGS-120).
 */

/** The gap between one sample's end and the next's start: the launch wrapper's rate
 * (NETCMD-13). Samples never overlap. */
export const NETCMD_POLL_MS = 200;
/** how often RetroArch is looked for while nothing streams */
export const LOOK_INTERVAL_MS = 1200;
/* samples in a row that may fail before the game is taken as stopped (NETCMD-14) */
const FAILED_SAMPLES = 3;
/* looks in a row with no answer before RetroArch is taken as closed, and its question withdrawn */
const UNANSWERED_LOOKS = 3;
const PROGRAM = 'RetroArch';

/** What the daemon is told to read: the disc and RetroArch's command port. */
export interface NetcmdSettings {
    disc: string;
    port: number;
}

/** The player's settings (`MABEL_DISC`, `MABEL_NETCMD_PORT`); null when no disc is
 * named. A port that isn't one throws: a reader that silently isn't there helps nobody. */
export function netcmdSettings(env: NodeJS.ProcessEnv): NetcmdSettings | null {
    const disc = namedDisc(env)?.path;
    if (!disc) return null;
    const portText = env.MABEL_NETCMD_PORT;
    const port = portText === undefined || portText === '' ? NETCMD_DEFAULT_PORT : Number(portText);
    guard(
        Number.isInteger(port) && !(port < 1) && !(port > 65535),
        `MABEL_NETCMD_PORT=${portText} isn't a port`,
    );
    return { disc, port };
}

/** The disc setting's name (DISC-04), and the one it had until 2026-12-18, still read when the
 * new one isn't set, so a tester whose setup wrote the old one keeps working. */
export const DISC_SETTING = 'MABEL_DISC';
export const OLD_DISC_SETTING = 'MABEL_NETCMD_DISC';

/** The disc the player named, resolved, with the setting that named it; null when none does. */
export function namedDisc(
    env: NodeJS.ProcessEnv,
): { path: string; setting: typeof DISC_SETTING | typeof OLD_DISC_SETTING } | null {
    const disc = env[DISC_SETTING];
    if (disc) return { path: path.resolve(disc), setting: DISC_SETTING };
    const old = env[OLD_DISC_SETTING];
    return old ? { path: path.resolve(old), setting: OLD_DISC_SETTING } : null;
}

type Daemon = Pick<
    MabelDaemon,
    | 'hasIpcBridge'
    | 'hasUnintroducedWrapper'
    | 'reportUnsupported'
    | 'ingestGameState'
    | 'ingestGameStopped'
> & { readingNow: Pick<ReadingNow, 'begin' | 'end'> };

interface Streaming {
    plugin: PinnedSource;
    session: NetcmdSession;
    run: RunIdentity;
    failures: number;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class NetcmdAttach {
    private streaming: Streaming | null = null;
    private lookedAt = -Infinity;
    private notice: string | null = null;
    private noticeFound = false;
    private lastLogged: string | null = null;
    private readonly open: OpenTry;
    /* the blocked games' sources: their disc is known, and RetroArch is asked for none of it */
    private blocked: readonly PinnedSource[] = [];
    private readonly question: EmulatorQuestion;
    /* which RetroArch this is: no process is known, so each one that comes back after it stopped
     * answering is another run, asked about again after a Not now (SETTINGS-108) */
    private runNumber = 1;
    private unanswered = 0;
    private closed = false;

    constructor(
        private readonly daemon: Daemon,
        private readonly desk: EmulatorDesk,
        private plugins: readonly PinnedSource[],
        private readonly host: {
            settings: NetcmdSettings;
            /** the one door to a plugin's code, awaited before RetroArch's memory is read */
            opener: PluginOpener;
            hashes: ImageHashes;
            /** why a file every reader depends on can't be used, or null (SETTINGS-367) */
            problem: () => string | null;
            log: (line: string) => void;
            now?: () => number;
            open?: OpenTry;
            platforms?: readonly Platform[];
            exposure?: (port: number) => Promise<PortExposure>;
            /** a game that couldn't be read, as a problem record (REPORTS-19) */
            onProblem?: (record: ProblemRecord) => void;
        },
    ) {
        this.open = host.open ?? openTryOn(host.settings.port);
        this.question = new EmulatorQuestion(desk, host.problem);
    }

    /** The sources it may read with (the cog's switches); stops one switched off. */
    setPlugins(plugins: readonly PinnedSource[], blocked: readonly PinnedSource[] = []): void {
        this.plugins = plugins;
        this.blocked = blocked;
        if (this.streaming && !plugins.includes(this.streaming.plugin)) this.stop('stopped');
    }

    /** Stops reading when a launch wrapper connects (NETCMD-15): its game is its own, so the
     * screens aren't told this one stopped. Called before the wrapper's first message. */
    wrapperConnected(): void {
        this.stop('handed-over');
        this.question.handedOver();
    }

    /** The desk took the answer away for `gameId` (Forget, Never, Block, a pause): reading stops
     * now, and a sample still under way is dropped (SETTINGS-121). */
    unread(gameId: string): void {
        if (this.streaming?.plugin.gameId === gameId) this.stop('unread');
    }

    /** One step: a sample while a game streams, else a look for one. Run one at a time. */
    async tick(): Promise<void> {
        if (this.wrapperThere()) return this.wrapperConnected();
        if (this.streaming) return this.sample(this.streaming);
        if (this.now() - this.lookedAt < LOOK_INTERVAL_MS) return;
        this.lookedAt = this.now();
        await this.look();
    }

    close(): void {
        this.closed = true;
        this.stop('stopped');
        this.question.ended();
        this.say(null);
    }

    private wrapperThere(): boolean {
        return this.daemon.hasIpcBridge() || this.daemon.hasUnintroducedWrapper();
    }

    private now(): number {
        return (this.host.now ?? monotonicMs)();
    }

    /* Identifies the named disc and, when RetroArch holds its game, starts streaming. */
    private async look(): Promise<void> {
        const match = matchConsole(
            { args: [this.host.settings.disc] },
            [...this.plugins, ...this.blocked],
            this.host.platforms ?? PLATFORMS,
            this.host.hashes,
        );
        const image = match?.console;
        if (!match?.plugin || !image) {
            this.question.ended();
            this.recordUnread(match);
            const answers = await this.retroArchAnswers(match);
            return this.gone() ? undefined : this.sayUnmatched(match, answers);
        }
        const plugin = match.plugin;
        if (!image.attachOverNetcmd) return this.notOverNetcmd(image, plugin.gameId);
        if (waitsToRestart(plugin)) return;
        const { buildId } = image;
        if (this.blocked.includes(plugin) || !this.question.mayLook(plugin.gameId, buildId))
            return this.askAbout(plugin, buildId);
        await this.lookIn(image, plugin, () => image.attachOverNetcmd?.(this.open));
    }

    /* The game is allowed: streams it when RetroArch holds it. */
    private async lookIn(
        { buildId, platform }: ConsoleImage,
        plugin: PinnedSource,
        attach: () => Promise<NetcmdMemory | null> | undefined,
    ): Promise<void> {
        const { gameId } = plugin;
        const runThen = this.runNumber;
        let memory: NetcmdMemory | null | undefined;
        try {
            memory = await attach();
        } catch (e) {
            /* Recovered: said on the screens, or expected (RetroArch not running) */
            return this.closed ? undefined : this.attachFailed(e, gameId, platform.id);
        }
        this.unanswered = 0;
        if (!memory) {
            /* RetroArch on its BIOS screen, or running another game: nothing waits for this game's
             * data any more (FIRSTRUN-22) */
            this.question.ended();
            return this.say(null);
        }
        const run = this.runOf(gameId, buildId);
        if (!this.stillMine(plugin) || !this.question.mayRead(run, PROGRAM)) return memory.close();
        /* the plugin is opened once RetroArch holds the game, before the session is made, then the
         * gate and the run are asked again (PLUGINLOAD-04); no process is known, so "the same" is
         * the same run */
        const step = await openStep(this.host.opener, plugin, {
            stillAllowed: () =>
                this.stillMine(plugin) &&
                !waitsToRestart(plugin) &&
                this.question.mayRead(run, PROGRAM),
            stillTheSame: () => this.runNumber === runThen,
        });
        if (step !== 'ready') return memory.close();
        const started = afterOpen(LOOP_TASK.netcmdRead, () => {
            /* a plugin by game's file is opened after the open step, and the gate asked again (GAMECODE-12) */
            const file = openedFirst(
                plugin,
                line => this.host.log(line),
                () => this.stillMine(plugin),
            );
            if (file) return this.startSession(plugin, memory, run, buildId);
            memory.close();
            return false;
        });
        if (started) await this.warnIfExposed();
    }

    /* what follows the open: the plugin's session on RetroArch's memory, and the listing */
    private startSession(
        plugin: PinnedSource,
        memory: NetcmdMemory,
        run: RunIdentity,
        buildId: string,
    ): boolean {
        const session = openNetcmdSession(plugin, memory);
        if (!session) return false;
        this.say(null);
        this.streaming = { plugin, session, run, failures: 0 };
        this.daemon.readingNow.begin(plugin.gameId, {
            program: PROGRAM,
            pid: null,
            buildId,
            how: "through RetroArch's network commands",
        });
        this.host.log(`Reading ${plugin.gameId} through RetroArch's network commands`);
        return true;
    }

    /* closed, or a wrapper came: nothing more is said or read here */
    private gone(): boolean {
        return this.closed || this.wrapperThere();
    }

    /* whether the game is still this reader's after RetroArch was asked: a wrapper may have come,
     * live reading been switched off or blocked, or the reader closed, meanwhile */
    private stillMine(plugin: PinnedSource): boolean {
        return !this.gone() && this.plugins.includes(plugin);
    }

    private stillBlocked(plugin: PinnedSource): boolean {
        return !this.gone() && this.blocked.includes(plugin);
    }

    /* a console whose games can't be read this way; a blocked one is said to be blocked, while a
     * RetroArch is there (SETTINGS-75) */
    private async notOverNetcmd(image: ConsoleImage, gameId: string): Promise<void> {
        const blocked = this.question.notReadUnasked(gameId, image.buildId);
        if (blocked !== null) {
            const there = await this.answersVersion();
            return this.gone() ? undefined : this.say(there ? blocked : null);
        }
        this.record('not-over-netcmd', image.platform.id);
        this.say(`${image.platform.label} games aren't read through RetroArch's network commands`);
    }

    /* Not allowed: the question is put while a RetroArch answers its version, and nothing of the
     * game is asked of it (SETTINGS-120). */
    private async askAbout(plugin: PinnedSource, buildId: string): Promise<void> {
        const { gameId } = plugin;
        const there = await this.answersVersion();
        if (!this.stillMine(plugin) && !this.stillBlocked(plugin)) return;
        if (!there) return this.noAnswer();
        this.unanswered = 0;
        this.question.ask(this.runOf(gameId, buildId), PROGRAM);
        this.say(this.question.notReadAsked(gameId, buildId));
    }

    private attachFailed(e: unknown, gameId: string, consoleId: string): void {
        /* RetroArch not running, or its port off: expected, and said nowhere */
        if (e instanceof NetcmdUnansweredError) {
            this.noAnswer();
            return this.say(null);
        }
        /* the console's RAM not found is its own branch; anything else, reading failed */
        this.record(
            e instanceof NetcmdNoRamError ? 'memory-not-found' : 'attach-failed',
            consoleId,
        );
        this.say(`${gameId}: ${messageOf(e)}`);
    }

    private runOf(gameId: string, buildId: string): RunIdentity {
        const startTime = String(this.runNumber);
        return { gameId, buildId, pid: null, startTime, path: null, via: 'network-commands' };
    }

    /* RetroArch didn't answer this look: after enough of them it has closed, and its question
     * goes with it */
    private noAnswer(): void {
        if (++this.unanswered < UNANSWERED_LOOKS) return;
        this.unanswered = 0;
        this.runNumber++;
        this.question.ended();
        this.say(null);
    }

    /* REPORTS-19: the reason is the branch that gave up, never the detail text; an image still
     * being hashed is passing, and records nothing */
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

    /* NETCMD-18 */
    private async warnIfExposed(): Promise<void> {
        const { port } = this.host.settings;
        try {
            if ((await (this.host.exposure ?? portExposure)(port)) === 'network') {
                this.host.log(`[WARN] ${exposedPortWarning(port)}`);
            }
        } catch (e) {
            /* Recovered: the exposure check is advisory, so a failure to run it is logged and
             * attaching goes on */
            this.host.log(`Couldn't check where RetroArch's command port listens: ${messageOf(e)}`);
        }
    }

    private async sample(s: Streaming): Promise<void> {
        /* the answer, before every sample: a no is never read past (SETTINGS-120) */
        if (!this.desk.mayReadRun(s.run)) return this.stop('unread');
        let state: Awaited<ReturnType<NetcmdSession['poll']>>;
        try {
            state = await s.session.poll();
        } catch (e) {
            /* Reported: RetroArch's game going away stops the stream (logged); any other failed
             * poll is logged once, and the stream stops after enough in a row */
            if (this.streaming !== s) return;
            if (e instanceof NetcmdGameGoneError) {
                this.host.log(`${s.plugin.gameId}: ${e.message}`);
                return this.stop('stopped');
            }
            this.logOnce(`Reading ${s.plugin.gameId} through RetroArch failed: ${messageOf(e)}`);
            /* RetroArch closed, or its replies stopped making sense */
            if (++s.failures >= FAILED_SAMPLES) this.stop('stopped');
            return;
        }
        /* stopped while it ran (a wrapper connected, the source switched off, the answer went) */
        if (this.streaming !== s) return;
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

    /* `unread`: the desk took the yes away, and has told the screens itself (SETTINGS-121) */
    private stop(why: 'stopped' | 'handed-over' | 'unread'): void {
        const s = this.streaming;
        if (!s) return;
        this.streaming = null;
        this.daemon.readingNow.end(s.plugin.gameId);
        this.lookedAt = this.now();
        try {
            s.session.close();
        } finally {
            if (why === 'stopped') this.daemon.ingestGameStopped(s.plugin.gameId);
        }
    }

    /* what the match says of a game it didn't read: the line, and the game and build id (SHELL-37) */
    private sayUnmatched(match: PluginMatch | null, running: boolean): void {
        /* "We found <game>" only while RetroArch answers: the named disc alone finds nothing, and
         * at start-up or after quitting it would fill the page with a game that isn't running
         * (SHELL-33) */
        this.say(match?.unsupportedDetail ?? null, running ? match?.unsupportedVersion : undefined);
    }

    /* Whether RetroArch answers its one VERSION command (NETCMD-01), asked only of a game that
     * would be said in plain words */
    private async retroArchAnswers(match: PluginMatch | null): Promise<boolean> {
        return match?.unsupportedVersion ? this.answersVersion() : false;
    }

    private async answersVersion(): Promise<boolean> {
        let link: Awaited<ReturnType<OpenTry>>;
        try {
            link = await this.open();
        } catch (e) {
            /* Recovered: RetroArch isn't there to ask: nothing is said of a game found */
            this.logOnce(`Couldn't ask RetroArch's command port: ${messageOf(e)}`);
            return false;
        }
        try {
            return (await link.version()) !== null;
        } finally {
            link.close();
        }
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

/** Runs `attach` one step at a time, NETCMD_POLL_MS after each ends, or its rest (REPORTS-66); returns the stop. */
export function runNetcmdAttach(attach: NetcmdAttach): () => void {
    let timer: NodeJS.Timeout | null = null;
    let stopped = false;
    const pace = new TickPace();
    const next = () => {
        if (stopped) return;
        timer = setTimeout(
            () => {
                pace.run(() => attach.tick()).then(next, e => {
                    console.error(`RetroArch reading: ${messageOf(e)}`);
                    next();
                });
            },
            Math.max(NETCMD_POLL_MS, pace.restMs()),
        );
    };
    next();
    return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        attach.close();
    };
}
