import {
    monotonicMs,
    openGameSession,
    type GameRefused,
    type MemoryReader,
    type OpenRefused,
    type ProcessEntry,
} from '@gameslate/sources';
import type { PluginSession } from '@gameslate/sdk/plugin';
import type { PinnedSource } from '../config/build-pins.js';
import type { GameSlateDaemon } from '../server.js';
import type { FoundVersion } from '../unsupported-version.js';
import type { ConsentDesk } from './consent-desk.js';
import type { RunIdentity } from './consent-view.js';
import { PROCESS_LOOK_MS } from './process-attach.js';
import type { ReadingNow } from './reading-now.js';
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

type Daemon = Pick<
    GameSlateDaemon,
    'reportUnsupported' | 'ingestGameState' | 'ingestGameStopped'
> & { readingNow: Pick<ReadingNow, 'end'> };

/* a run seen this long: identified, its handle held so its id can't be used again meanwhile */
interface Known {
    found: Identified;
    /** why this run is not tried again (said once), until it ends */
    blocked: string | null;
}

interface Streaming {
    plugin: PinnedSource;
    session: PluginSession;
    reader: MemoryReader;
    run: RunIdentity;
    exeName: string;
    failures: number;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const runOf = (found: Identified): RunIdentity => ({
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
    private notice: string | null = null;
    private lastLogged: string | null = null;
    /* the process whose unchecked version is on the screen */
    private unchecked: number | null = null;

    constructor(
        private readonly daemon: Daemon,
        private readonly desk: Pick<ConsentDesk, 'fromProgram' | 'mayReadRun'>,
        private plugins: readonly PinnedSource[],
        private readonly host: {
            access: ProgramAccess;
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
    }

    /** One step: a sample while a game streams, else a look for one. */
    tick(): void {
        if (this.streamingNow) return this.sample(this.streamingNow);
        if (this.now() - this.lookedAt < PROCESS_LOOK_MS) return;
        this.lookedAt = this.now();
        this.look();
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

    private look(): void {
        const { access, programs, ownPid } = this.host;
        const processes = access.list();
        this.forgetGone(new Set(processes.map(p => p.pid)));
        for (const candidate of listedCandidates(processes, ownPid, programs)) {
            const known = this.knownRun(candidate);
            if (!known || known.blocked !== null) continue;
            const plugin = this.pluginFor(known.found.entry);
            if (!plugin) continue;
            const run = runOf(known.found);
            /* the answer is asked for next, by `mayReadRun`: this only puts the run to the desk */
            void this.desk.fromProgram({
                gameId: run.gameId,
                program: known.found.entry.exeName,
                pid: run.pid,
                buildId: run.buildId,
                run: { startTime: run.startTime, path: run.path },
            });
            if (this.desk.mayReadRun(run) && this.start(known, plugin, run)) return;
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
            this.notRead(candidate, result.not);
            this.runs.set(pid, null);
            return null;
        }
        const known = { found: result.identified, blocked: null };
        this.runs.set(pid, known);
        return known;
    }

    /* a listed program that isn't read: logged by kind, never a path or a hash; a build the list
     * doesn't have is the unchecked-version screen (SHELL-32 to 39, WINGAME-06) */
    private notRead(candidate: Candidate, why: NotIdentified): void {
        const { pid, exeName } = candidate.process;
        this.host.log(`${exeName} (PID ${pid}) is not read: ${why.kind}`);
        const gameId = candidate.entries[0]?.gameId;
        if (why.kind !== 'build-unlisted' || gameId === undefined) return;
        this.unchecked = pid;
        this.say(`${exeName}: a version GameSlate hasn't checked`, {
            gameId,
            buildId: why.buildId,
        });
    }

    /* runs whose process has left the list: their handles are let go (never the streaming one's) */
    private forgetGone(listed: ReadonlySet<number>): void {
        for (const [pid, known] of this.runs) {
            if (listed.has(pid) || this.streamingNow?.run.pid === pid) continue;
            known?.found.program.close();
            this.runs.delete(pid);
        }
        if (this.unchecked !== null && !listed.has(this.unchecked)) {
            this.unchecked = null;
            this.say(null);
        }
    }

    /* opens the allowed run for reading and starts the plugin's session on it */
    private start(known: Known, plugin: PinnedSource, run: RunIdentity): boolean {
        const { found } = known;
        const { exeName } = found.entry;
        const reader = this.host.access.open(found);
        if ('refused' in reader) {
            this.refused(known, reader);
            return false;
        }
        let session: PluginSession | null;
        try {
            session = openGameSession(plugin, reader);
        } catch (e) {
            /* Recovered: a plugin that can't start on this game (a lookup the core refuses, or its
             * own failure) is said once and not tried again for this run; its reader is closed */
            known.blocked = `${run.gameId}: ${messageOf(e)}`;
            this.say(known.blocked);
            return false;
        }
        if (!session) {
            known.blocked = `${run.gameId}: the plugin did not start`;
            this.say(known.blocked);
            return false;
        }
        this.streamingNow = { plugin, session, reader, run, exeName, failures: 0 };
        this.say(null);
        this.host.log(`Reading ${run.gameId} in ${exeName} (PID ${run.pid})`);
        return true;
    }

    private refused(known: Known, refusal: GameRefused): void {
        const { found } = known;
        const pid = found.program.pid;
        if (refusal.refused === 'gone' || refusal.refused === 'changed') {
            /* not this run any more: let it go, and the next look identifies what is there */
            found.program.close();
            this.runs.delete(pid);
            return;
        }
        const { exeName, gameId } = found.entry;
        const text =
            refusal.refused === 'no-image' || refusal.refused === 'two-images'
                ? OWN_REFUSALS[refusal.refused]
                : this.host.access.refusalText(exeName, refusal);
        known.blocked = `${gameId}: ${text}`;
        this.say(known.blocked);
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
    private say(detail: string | null, found?: FoundVersion): void {
        if (detail === this.notice) return;
        this.notice = detail;
        if (found) this.daemon.reportUnsupported(detail, undefined, found);
        else this.daemon.reportUnsupported(detail);
    }

    private logOnce(line: string): void {
        if (line === this.lastLogged) return;
        this.lastLogged = line;
        this.host.log(line);
    }
}
