import {
    monotonicMs,
    openGameSession,
    type GameRefused,
    type MemoryReader,
    type OpenRefused,
    type ProcessEntry,
} from '@mabelguide/sources';
import type { PluginSession } from '@mabelguide/sdk/plugin';
import type { PinnedSource } from '../config/build-pins.js';
import { openedFirst } from './open-first.js';
import type { MabelDaemon } from '../server.js';
import type { FoundVersion } from '../unsupported-version.js';
import type { ConsentDesk } from './consent-desk.js';
import type { RunIdentity } from './consent-view.js';
import { PROCESS_LOOK_MS } from './process-attach.js';
import type { ReadingNow } from './reading-now.js';
import { waitsToRestart } from './restart-wait.js';
import { afterOpen, openStep } from './open-step.js';
import { LOOP_TASK } from '../loop-watch.js';
import type { PluginOpener } from '../plugins/plugin-opener.js';
import { listedCandidates, type Candidate } from './windows-program-gate.js';
import type { Identified, NotIdentified } from './windows-program-identity.js';
import type { WindowsProgram } from './windows-programs.js';

/*
 * The daemon's own reader of a PC game on Windows (docs/specs/windows-games.md): a listed running
 * program is identified once per run, the consent desk is asked about that run, and only after
 * an Allow for exactly that run is its memory opened and a plugin's session started. The desk is
 * asked before every sample, and a yes taken away closes the session and the handle in the same
 * step (WINGAME-08). The command line is never given (WINGAME-19).
 */

/* samples in a row that may fail before the game is taken as stopped (as the emulator reader) */
const FAILED_SAMPLES = 3;
/* times a program that couldn't be read is looked at again before it is given up on, and times a
 * plugin that declines to start is tried again before that is said */
const TRIES = 3;
const DECLINES = 5;

/** What the reader needs of Windows: the process list, identifying a candidate (which opens it
 * with the limited right only) and opening an identified run for reading. */
export interface ProgramAccess {
    list(): ProcessEntry[];
    /** null when the PC's folders aren't known yet: nothing is identified, and it asks again */
    identify(candidate: Candidate): { identified: Identified } | { not: NotIdentified } | null;
    open(found: Identified): MemoryReader | GameRefused;
    /** what the player is told when Windows refused an open, in its own words */
    refusalText(exeName: string, refusal: OpenRefused): string;
}

type Daemon = Pick<MabelDaemon, 'reportUnsupported' | 'ingestGameState' | 'ingestGameStopped'> & {
    readingNow: Pick<ReadingNow, 'begin' | 'end'>;
};

/* a run seen this long: identified, its handle held so its id can't be used again meanwhile */
interface Known {
    found: Identified;
    /** why this run is not tried again (said once), until it ends */
    blocked: string | null;
    /** times the plugin didn't start on it: a game just launched may not be ready (tried again) */
    declined: number;
    /** times Windows answered `failed` to the open for reading (tried again, up to TRIES) */
    failedOpens: number;
}

interface Streaming {
    plugin: PinnedSource;
    session: PluginSession;
    reader: MemoryReader;
    run: ProgramRun;
    exeName: string;
    failures: number;
}

/* a PC game's run always has its process */
type ProgramRun = RunIdentity & { pid: number; path: string };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const runOf = (found: Identified): ProgramRun => ({
    gameId: found.entry.gameId,
    pid: found.program.pid,
    buildId: found.entry.buildId,
    startTime: String(found.program.startTime),
    path: found.program.path,
});

/* what a refusal that isn't Windows' own is told as (fixed words, never a path) */
const OWN_REFUSALS = {
    changed: 'the program was started again',
    'no-image': "its memory doesn't hold the build that was checked",
    'two-images': 'its memory holds two copies of the build that was checked',
} as const;

export class ProgramAttach {
    private streamingNow: Streaming | null = null;
    /* by process id; null for a program that was looked at and isn't one to read */
    private readonly runs = new Map<number, Known | null>();
    private lookedAt = -Infinity;
    private looking = false;
    private notice: string | null = null;
    private lastLogged: string | null = null;
    /* the process whose notice is on the screen: it goes when that program leaves */
    private noticePid: number | null = null;
    /* which process is the game's one question (two copies of one game ask once) */
    private readonly asked = new Map<string, number>();
    /* looks at a program that couldn't be identified, by process id (tried again, up to a limit) */
    private readonly tries = new Map<number, number>();

    constructor(
        private readonly daemon: Daemon,
        private readonly desk: Pick<ConsentDesk, 'fromProgram' | 'mayReadRun' | 'runEnded'>,
        private plugins: readonly PinnedSource[],
        private readonly host: {
            access: ProgramAccess;
            /** the one door to a plugin's code, awaited before a program's memory is opened */
            opener: PluginOpener;
            /** the core's list (a test gives its own) */
            programs?: readonly WindowsProgram[];
            ownPid: number;
            log: (line: string) => void;
            now?: () => number;
        },
    ) {}

    get streaming(): boolean {
        return this.streamingNow !== null;
    }

    /** The sources it may read with (the cog's switches); stops one switched off. */
    setPlugins(plugins: readonly PinnedSource[]): void {
        this.plugins = plugins;
        const s = this.streamingNow;
        if (s && !plugins.includes(s.plugin)) this.stop('stopped');
    }

    /** The desk took the answer away for `gameId` (Forget, Never, Block, a pause): the session
     * and the handle close now, not at the next sample (WINGAME-08). */
    unread(gameId: string): void {
        if (this.streamingNow?.run.gameId === gameId) this.stop('unread');
        /* a "did not start" notice is about a yes: it goes with the yes */
        const pid = this.asked.get(gameId);
        if (pid !== undefined && this.noticePid === pid) this.say(null);
    }

    /** One step: a sample while a game streams, else a look for one. */
    async tick(): Promise<void> {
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
        for (const known of this.runs.values()) known?.found.program.close();
        this.runs.clear();
        this.say(null);
    }

    private now(): number {
        return (this.host.now ?? monotonicMs)();
    }

    private async look(): Promise<void> {
        const { access, programs, ownPid } = this.host;
        const processes = access.list();
        const listed = new Set(processes.map(p => p.pid));
        this.forgetGone(listed);
        for (const candidate of listedCandidates(processes, ownPid, programs)) {
            const known = this.knownRun(candidate);
            if (!known || known.blocked !== null) continue;
            const plugin = this.pluginFor(known.found.entry);
            if (!plugin) continue;
            const run = runOf(known.found);
            /* one question per game: another copy waits until the first one's program quits */
            const first = this.asked.get(run.gameId);
            if (first !== undefined && first !== run.pid && listed.has(first)) continue;
            this.asked.set(run.gameId, run.pid);
            /* the answer is asked for next, by `mayReadRun`: this only puts the run to the desk */
            void this.desk.fromProgram({
                gameId: run.gameId,
                program: known.found.entry.exeName,
                pid: run.pid,
                buildId: run.buildId,
                run: { startTime: run.startTime, path: run.path },
            });
            if (this.desk.mayReadRun(run) && (await this.start(known, plugin, run))) return;
        }
    }

    /* the plugin this release pinned for the entry, loaded and switched on; else none */
    private pluginFor(entry: WindowsProgram): PinnedSource | undefined {
        return this.plugins.find(
            p =>
                p.releasePinned === true &&
                p.pluginId === entry.pluginId &&
                p.gameId === entry.gameId,
        );
    }

    /* identified once per run: later looks use what was found (the handle is held meanwhile) */
    private knownRun(candidate: Candidate): Known | null | undefined {
        const { pid } = candidate.process;
        if (this.runs.has(pid)) return this.runs.get(pid);
        const result = this.host.access.identify(candidate);
        if (result === null) return undefined;
        if ('not' in result) {
            if (this.again(pid, result.not)) return undefined;
            this.notRead(candidate, result.not);
            this.runs.set(pid, null);
            return null;
        }
        const known = { found: result.identified, blocked: null, declined: 0, failedOpens: 0 };
        this.runs.set(pid, known);
        return known;
    }

    /* a file held for a moment (a virus scanner) or a program that wouldn't open is looked at
     * again at the next look, up to TRIES; the rest is a no for this run */
    private again(pid: number, why: NotIdentified): boolean {
        const retry =
            why.kind === 'file-unreadable' ||
            (why.kind === 'not-opened' && why.refused === 'failed');
        const tried = (this.tries.get(pid) ?? 0) + 1;
        this.tries.set(pid, tried);
        return retry && tried < TRIES;
    }

    /* a listed program that isn't read: logged by kind, never a path or a hash; a build the list
     * doesn't have is the unchecked-version screen (SHELL-32 to 39, WINGAME-06) */
    private notRead(candidate: Candidate, why: NotIdentified): void {
        const { pid, exeName } = candidate.process;
        this.host.log(`${exeName} (PID ${pid}) is not read: ${why.kind}`);
        const gameId = candidate.entries[0]?.gameId;
        if (gameId === undefined) return;
        if (why.kind === 'file-differs')
            return this.say(`${exeName}: this copy isn't the one Mabel checked`, undefined, pid);
        if (why.kind !== 'build-unlisted') return;
        this.say(
            `${exeName}: a version Mabel hasn't checked`,
            { gameId, buildId: why.buildId },
            pid,
        );
    }

    /* runs whose process has left the list: their handles are let go (never the streaming one's) */
    private forgetGone(listed: ReadonlySet<number>): void {
        for (const [pid, known] of this.runs) {
            if (listed.has(pid) || this.streamingNow?.run.pid === pid) continue;
            if (known) {
                /* its question goes with it: an Allow can't be kept for a program that is gone */
                this.desk.runEnded(runOf(known.found));
                known.found.program.close();
            }
            this.runs.delete(pid);
        }
        for (const [pid] of this.tries) if (!listed.has(pid)) this.tries.delete(pid);
        for (const [gameId, pid] of this.asked) if (!listed.has(pid)) this.asked.delete(gameId);
        if (this.noticePid !== null && !listed.has(this.noticePid)) this.say(null);
    }

    /* opens the allowed run for reading and starts the plugin's session on it */
    private async start(known: Known, plugin: PinnedSource, run: ProgramRun): Promise<boolean> {
        if (waitsToRestart(plugin)) return false;
        /* the plugin is opened before the program's memory, then the gate and the run are asked
         * again (PLUGINLOAD-04) */
        const step = await openStep(this.host.opener, plugin, {
            stillAllowed: () =>
                this.plugins.includes(plugin) &&
                !waitsToRestart(plugin) &&
                this.desk.mayReadRun(run),
            stillTheSame: () => this.runs.get(run.pid) === known,
        });
        if (step !== 'ready') return false;
        return afterOpen(LOOP_TASK.programRead, () => this.readOpened(known, plugin, run));
    }

    /* what follows the open: the program's memory, then the plugin's session on it */
    private readOpened(known: Known, plugin: PinnedSource, run: ProgramRun): boolean {
        const { found } = known;
        const { exeName } = found.entry;
        const wanted = () => this.plugins.includes(plugin);
        if (!openedFirst(plugin, line => this.host.log(line), wanted)) return false;
        const reader = this.openedOrFailed(found);
        if ('refused' in reader) {
            this.refused(known, reader);
            return false;
        }
        /* "three in a row" counts opens that fail one after another, not three in the whole run */
        known.failedOpens = 0;
        let session: PluginSession | null;
        try {
            session = openGameSession(plugin, reader);
        } catch (e) {
            /* Recovered: a plugin that can't start on this game (a lookup the core refuses, or its
             * own failure) is tried again like a decline, and said after DECLINES; its reader is
             * closed */
            return this.declined(known, messageOf(e));
        }
        if (!session) {
            /* switched off as it started (a busy PC): it restarts, so it didn't decline */
            if (plugin.switchedOff?.()) return false;
            return this.declined(known, 'the plugin did not start');
        }
        this.streamingNow = { plugin, session, reader, run, exeName, failures: 0 };
        this.say(null);
        /* listed as read now that the program's memory is open and its session is going */
        this.daemon.readingNow.begin(run.gameId, {
            program: exeName,
            pid: run.pid,
            buildId: run.buildId,
            how: "program's memory",
        });
        this.host.log(`Reading ${run.gameId} in ${exeName} (PID ${run.pid})`);
        return true;
    }

    /* a game just launched may not be ready: the plugin is tried again at the next looks, and said
     * only after DECLINES of them */
    private declined(known: Known, why: string): false {
        /* said after DECLINES, and still tried at every look: the plugin may be ready later */
        if (++known.declined >= DECLINES)
            this.say(`${known.found.entry.gameId}: ${why}`, undefined, known.found.program.pid);
        return false;
    }

    /* an open that throws (a region query failing) is a `failed` answer, said on screen and not
     * logged again at every look */
    private openedOrFailed(found: Identified): MemoryReader | GameRefused {
        try {
            return this.host.access.open(found);
        } catch (e) {
            /* Recovered: counted as a failed open, with the cause logged once */
            this.logOnce(`${found.entry.exeName}: opening it for reading failed: ${messageOf(e)}`);
            return { refused: 'failed' };
        }
    }

    private refused(known: Known, refusal: GameRefused): void {
        const { found } = known;
        const pid = found.program.pid;
        if (refusal.refused === 'gone' || refusal.refused === 'changed') {
            /* not this run any more: its question goes with it (WINGAME-12), it is let go, and the
             * next look identifies what is there */
            this.desk.runEnded(runOf(found));
            found.program.close();
            this.runs.delete(pid);
            /* and its slot as the game's one question, so a second copy is asked about */
            if (this.asked.get(found.entry.gameId) === pid) this.asked.delete(found.entry.gameId);
            return;
        }
        const { exeName, gameId } = found.entry;
        /* one `failed` answer is looked at again, as identifying is; TRIES of them are said */
        if (refusal.refused === 'failed' && ++known.failedOpens < TRIES) return;
        /* a copy that can't be read gives up the game's one slot, so a second copy is asked about */
        if (this.asked.get(gameId) === pid) this.asked.delete(gameId);
        const text =
            refusal.refused === 'no-image' || refusal.refused === 'two-images'
                ? OWN_REFUSALS[refusal.refused]
                : this.host.access.refusalText(exeName, refusal);
        known.blocked = `${gameId}: ${text}`;
        this.say(known.blocked, undefined, pid);
    }

    private sample(s: Streaming): void {
        /* the answer, before every sample: a no is never read past (WINGAME-08) */
        if (!this.desk.mayReadRun(s.run)) return this.stop('unread');
        if (!s.reader.running()) {
            this.host.log(`${s.run.gameId}: ${s.exeName} exited`);
            return this.stop('stopped');
        }
        let state: ReturnType<PluginSession['poll']>;
        try {
            state = s.session.poll();
        } catch (e) {
            /* Recovered: a failed read is logged once and counted; the attach stops after enough
             * failures in a row */
            this.logOnce(`Reading ${s.run.gameId} in ${s.exeName} failed: ${messageOf(e)}`);
            if (++s.failures >= FAILED_SAMPLES) this.stop('stopped');
            return;
        }
        s.failures = 0;
        if (state) {
            this.daemon.ingestGameState(
                s.run.gameId,
                s.plugin.stateSchemaVersion,
                s.plugin.capabilities,
                state,
            );
        }
    }

    /* Closes the session (which closes the read handle) in this step. The identification's handle
     * stays until the process leaves, so its id can't be used again. */
    private stop(why: 'stopped' | 'unread'): void {
        const s = this.streamingNow;
        if (!s) return;
        this.streamingNow = null;
        this.lookedAt = this.now();
        try {
            s.session.close();
        } finally {
            this.daemon.readingNow.end(s.run.gameId);
            if (why === 'stopped') this.daemon.ingestGameStopped(s.run.gameId);
        }
    }

    /* Its own notice only: clearing never takes down another reader's. */
    private say(detail: string | null, found?: FoundVersion, pid?: number): void {
        if (detail === this.notice) return;
        const before = this.notice;
        this.notice = detail;
        this.noticePid = detail === null ? null : (pid ?? null);
        /* taking a notice back takes back that one only, never another reader's (onlyIf) */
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
