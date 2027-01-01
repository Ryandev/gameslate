import { spawn } from 'node:child_process';
import path from 'node:path';
import net from 'node:net';
import { plainPluginText, type GameState, type ProblemRecord } from '@mabelguide/sdk';
import {
    currentOs,
    openPluginSession,
    type IpcEndpoint,
    processesOf,
    type GamePlugin,
    type ReadingSession,
    type ConsoleImage,
    type MemoryReader,
} from '@mabelguide/sources';
import type { IpcMessage } from '../config/boundaries.js';
import type { PackProvider } from '../pack/pack-views.js';
import { buildIdOf } from './process-match.js';
import { matchedWalk } from './process-walk.js';
import type { PinnedSource } from '../config/build-pins.js';
import { openedForWrapper, type RefusalNotice } from './open-first.js';
import type { ImageHashes } from '../pack/image-hashes.js';
import { plainBuildId, type FoundVersion } from '../unsupported-version.js';
import { logRefused, neverReadNotice } from './never-read.js';
import { notReadNotice } from './reading-blocks.js';
import { waitsToRestart } from './restart-wait.js';
import { UnclaimedConsoles } from './unclaimed-console.js';
import type { PluginOpener } from '../plugins/plugin-opener.js';

/** What the wrapper asks before it opens a game and while it reads one (SETTINGS-74): the block
 * file is read at each ask, so a block made after launch stops the reading within a poll. */
export interface ReadingGate {
    refused(gameId: string): boolean;
    titleOf(gameId: string): string;
    /** why the file can't be used, said instead of "blocked" (SETTINGS-78) */
    problem?(): string | null;
}

const POLL_MS = 200;

/** One polled state, with the plugin build that read it: the daemon may have loaded another
 * build since this game started (a deploy, an update in the cog), and keeps the state for later
 * only under the build that read it. */
export function bridgeStateMessage(
    plugin: GamePlugin,
    readBy: PackProvider | undefined,
    state: GameState,
): IpcMessage {
    return {
        type: 'bridge:state',
        gameId: plugin.gameId,
        stateSchemaVersion: plugin.stateSchemaVersion,
        capabilities: plugin.capabilities,
        ...(readBy ? { plugin: readBy } : {}),
        state,
    };
}

/** A record the wrapper sends the daemon, and its plugin's own words beside it. */
export type WrapperProblem = Omit<Extract<IpcMessage, { type: 'bridge:problem' }>, 'type'>;

/** The IPC message that carries a record, and its plugin's words beside it, to the daemon. */
export const problemMessage = (problem: WrapperProblem): IpcMessage => ({
    type: 'bridge:problem',
    ...problem,
});

/** The IPC message that says a game isn't read: the developer's line, and (SHELL-37) the game's
 * plugin and the build id, from which the daemon words it for the player. */
export const unsupportedMessage = (detail: string, version?: FoundVersion): IpcMessage => ({
    type: 'bridge:unsupported',
    detail,
    /* a build id that isn't a plain token is sent as none: one over the message's size would fail
     * its schema and lose the line too */
    ...(version ? { version: { ...version, buildId: plainBuildId(version.buildId) } } : {}),
});

/* distinct problems a wrapper sends in its life: a plugin failing every tick is one */
const MAX_SENT_PROBLEMS = 100;

/**
 * A plugin's failures in the wrapper, for the daemon's problem log (REPORTS-16): each distinct
 * record once, queued while the daemon isn't connected (the plugins load, and may fail, before
 * the link exists). A failed read is told once a run of them, after its record (REPORTS-25).
 */
export class WrapperProblems {
    private readonly seen = new Set<string>();
    private readonly pending: IpcMessage[] = [];
    private send: ((message: IpcMessage) => boolean) | null = null;
    /* the failed read the daemon was told of, while no state was read since */
    private stopped: Extract<IpcMessage, { type: 'bridge:reading-stopped' }> | null = null;

    /** `said` is the plugin's error's own words, sent beside the record, plain, for the PC's page
     * alone (REPORTS-26): the first a record was made with. */
    add(record: ProblemRecord, said?: string): void {
        const signature = JSON.stringify(record);
        if (this.seen.has(signature) || this.seen.size >= MAX_SENT_PROBLEMS) return;
        this.seen.add(signature);
        const words = said === undefined ? null : plainPluginText(said);
        this.pending.push(problemMessage(words === null ? { record } : { record, said: words }));
        this.flush();
    }

    /** The plugin's `poll` failed: the daemon says its game's reading stopped (REPORTS-25). */
    readingFailed(record: ProblemRecord): void {
        if (this.stopped) return;
        this.stopped = { type: 'bridge:reading-stopped', record };
        this.pending.push(this.stopped);
        this.flush();
    }

    /** The next failed read is told again: a state was read and sent, or the game's session ended. */
    tellAgain(): void {
        this.stopped = null;
    }

    /** A connection to the daemon: a restarted daemon has no line up, so the failed read is told
     * again (a plugin waiting for its restart fails no more reads: REPORTS-54), and what queued
     * while it was away goes now. */
    relinked(): void {
        if (this.stopped && !this.pending.includes(this.stopped)) this.pending.push(this.stopped);
        this.flush();
    }

    /** Where records go: true once one is written to the daemon's socket. */
    attach(send: (message: IpcMessage) => boolean): void {
        this.send = send;
        this.flush();
    }

    flush(): void {
        while (this.send && this.pending[0] && this.send(this.pending[0])) this.pending.shift();
    }
}

/** A read state goes to the daemon, which takes its stopped line down: the next failed read is
 * told again (REPORTS-25). */
export function sendState(
    link: { send(message: IpcMessage): boolean },
    problems: Pick<WrapperProblems, 'tellAgain'>,
    message: IpcMessage,
): void {
    link.send(message);
    problems.tellAgain();
}

/**
 * The wrapper's connection to the daemon. It introduces itself on every connection (the daemon
 * reads only its descendants), and reconnects on the next tick after a daemon restart.
 */
class DaemonLink {
    private sock: net.Socket | null = null;
    private connecting = false;

    constructor(
        private readonly socketPath: string,
        private readonly onConnect: () => void = () => undefined,
    ) {
        this.connect();
    }

    /** Reconnects if the daemon restarted, even while nothing is sent (no game found yet). */
    keepConnected(): void {
        if (!this.sock) this.connect();
    }

    /** Whether the message was written: not while the daemon is away. */
    send(msg: IpcMessage): boolean {
        if (!this.sock) this.connect();
        if (!this.sock || this.sock.destroyed) return false;
        try {
            this.sock.write(JSON.stringify(msg) + '\n');
            return true;
        } catch {
            /* Recovered: daemon restarting: the socket's 'close' handler reconnects and state resends. */
            return false;
        }
    }

    end(): void {
        this.sock?.end();
    }

    private connect(): void {
        if (this.sock || this.connecting) return;
        this.connecting = true;
        const sock = net.createConnection(this.socketPath);
        sock.on('connect', () => {
            this.connecting = false;
            this.sock = sock;
            this.send({ type: 'bridge:hello', pid: process.pid });
            this.onConnect();
        });
        sock.on('error', () => {
            sock.destroy();
        });
        sock.on('close', () => {
            this.connecting = false;
            if (this.sock === sock) this.sock = null;
        });
    }
}

/**
 * What the wrapper last told the daemon it opened (`bridge:reading`). A daemon that restarted
 * mid-game has no record of it, and asks about a program no one named: so it is said again on every
 * connection, until the game stops (SETTINGS-108).
 */
export class ReadingAnnouncer {
    private last: IpcMessage | null = null;

    constructor(private readonly link: { send(message: IpcMessage): boolean }) {}

    announce(message: IpcMessage): void {
        this.last = message;
        this.link.send(message);
    }

    clear(): void {
        this.last = null;
    }

    /** A connection to the daemon was made. */
    resend(): void {
        if (this.last) this.link.send(this.last);
    }
}

/** What a wrapper reads its game with, and where the plugins' failures go. */
export interface WrapperReading {
    plugins: readonly PinnedSource[];
    /** the plugin's folder read again, when it holds another version than the one this wrapper
     * started with: its sources, which replace the wrapper's (GAMECODE-13); null when the folder
     * holds the same manifest, so a changed file is a refusal (GAMECODE-10) */
    reload?: (pluginId: string) => readonly PinnedSource[] | null;
    providers: ReadonlyMap<string, PackProvider>;
    /** the sha1s of the game images emulators run, checked against their pins */
    hashes: ImageHashes;
    /** the plugins' failures, sent on to the daemon */
    problems: WrapperProblems;
    /** what the player blocked, asked again at every poll (SETTINGS-74) */
    gate: ReadingGate;
    /** the one door to a plugin's code, awaited before a game's memory is opened (PLUGINLOAD-04) */
    opener: PluginOpener;
}

/** Finds the game among the wrapped process and its descendants, then streams its state. */
export class WrappedGame {
    private pid: number | null = null;
    private plugin: PinnedSource | null = null;
    private session: ReadingSession | null = null;
    private lastOpenError: string | null = null;
    private readonly unclaimed = new UnclaimedConsoles();
    private readonly refusedNotices = new Set<string>();
    private lastBlockedNotice: string | null = null;
    /* the line of a game found but not read that the screens are told, until it is taken back */
    private unsupportedSaid: string | null = null;

    private readonly announcer: ReadingAnnouncer;

    /* a game's file that wouldn't open is said to the screens once, and taken back when it opens */
    private readonly refusalNotice: RefusalNotice = {
        say: detail => this.link.send({ type: 'bridge:unsupported', detail }),
        clear: detail => this.link.send({ type: 'bridge:unsupported-gone', detail }),
    };

    constructor(
        private readonly reading: WrapperReading,
        private readonly link: DaemonLink,
    ) {
        this.announcer = new ReadingAnnouncer(link);
    }

    /** The daemon connected (again): it is told what is being read. */
    reannounce(): void {
        this.announcer.resend();
    }

    private get gate() {
        return this.reading.gate;
    }

    /* a scan awaits the plugin's open, so a tick that comes while one is under way does nothing */
    private scanning = false;

    async tick(rootPid: number): Promise<void> {
        if (this.session && this.pid !== null) return this.poll();
        if (this.scanning) return;
        this.scanning = true;
        await this.scan(rootPid).finally(() => (this.scanning = false));
    }

    stop(): void {
        this.reading.problems.tellAgain();
        this.session?.close();
        this.session = null;
        this.announcer.clear();
        if (this.plugin) this.link.send({ type: 'bridge:stopped', gameId: this.plugin.gameId });
        this.pid = null;
        this.plugin = null;
    }

    private poll(): void {
        /* blocked since it was opened: stop reading now (SETTINGS-74) */
        if (this.plugin && this.gate.refused(this.plugin.gameId)) {
            this.stop();
            return;
        }
        if (this.pid !== null && !processesOf(currentOs()).isRunning(this.pid)) {
            this.stop();
            return;
        }
        const state = this.session?.poll();
        /* closed in the emulator, or another loaded: looked for afresh at the next tick */
        if (this.session?.gone()) {
            this.stop();
            return;
        }
        if (!state || !this.plugin) return;
        const readBy = this.reading.providers.get(this.plugin.gameId);
        sendState(this.link, this.reading.problems, bridgeStateMessage(this.plugin, readBy, state));
    }

    /*
     * A plugin that fails to start (or an emulated game whose RAM can't be pinned down) is told to
     * the player once, not every tick, and retried: it may be a passing state of the game.
     */
    private open(
        plugin: PinnedSource,
        reader: MemoryReader,
        emulated: ConsoleImage | undefined,
    ): ReadingSession | null {
        try {
            return openPluginSession(plugin, reader, emulated);
        } catch (e) {
            /* Recovered: a plugin that cannot open is sent to the app as 'bridge:unsupported'
             * once, and the caller gets no session (null) */
            const detail = `${plugin.gameId}: ${e instanceof Error ? e.message : String(e)}`;
            if (detail !== this.lastOpenError)
                this.link.send({ type: 'bridge:unsupported', detail });
            this.lastOpenError = detail;
            return null;
        }
    }

    /* A verified build id is required; a game with an unknown build is reported, never read:
     * after the whole walk, and only when no process of it was read, so a supported game found
     * after an unsupported one isn't called unsupported; and taken back once it is gone (SHELL-33) */
    private async scan(rootPid: number): Promise<void> {
        const found: { detail?: string; message?: IpcMessage } = {};
        const opened = await this.scanWalk(rootPid, (detail, version) => {
            if (found.detail !== undefined) return;
            found.detail = detail;
            found.message = unsupportedMessage(detail, version);
        });
        if (opened || found.detail === undefined || found.message === undefined) {
            /* not taken back until the daemon took the word: it is asked again next tick */
            const said = this.unsupportedSaid;
            if (said !== null && this.link.send({ type: 'bridge:unsupported-gone', detail: said }))
                this.unsupportedSaid = null;
            return;
        }
        if (this.link.send(found.message)) this.unsupportedSaid = found.detail;
    }

    /* Whether a game found may be opened now. */
    private mayOpen(plugin: PinnedSource): boolean {
        /* blocked: named to the player, never opened (SETTINGS-74, 75) */
        if (this.gate.refused(plugin.gameId)) {
            const detail = notReadNotice(
                this.gate.titleOf(plugin.gameId),
                this.gate.problem?.() ?? null,
            );
            if (detail !== this.lastBlockedNotice)
                this.link.send({ type: 'bridge:unsupported', detail });
            this.lastBlockedNotice = detail;
            return false;
        }
        this.lastBlockedNotice = null;
        /* its plugin was switched off as it started: not opened again until it may restart */
        return !waitsToRestart(plugin);
    }

    /* The walk itself: true once a game is opened; a game found but not read goes to `unsupported` */
    private async scanWalk(
        rootPid: number,
        unsupported: (detail: string, version: FoundVersion | undefined) => void,
    ): Promise<boolean> {
        for (const { pid, match } of matchedWalk(
            rootPid,
            this.reading.plugins,
            this.reading.hashes,
        )) {
            const { plugin, peExePath, console: emulated, unsupportedDetail } = match;
            const { unsupportedVersion } = match;
            /* never read (SETTINGS-104, 105): nothing opened or recorded, but its children are
             * still walked to: the loop goes on to the next pid */
            if (match.refused) {
                if (match.refusedProgram !== undefined) {
                    logRefused(match.refusedProgram);
                    const detail = neverReadNotice(match.refusedProgram);
                    /* said once, not on every scan tick */
                    if (!this.refusedNotices.has(detail)) {
                        this.refusedNotices.add(detail);
                        this.link.send({ type: 'bridge:unsupported', detail });
                    }
                }
                continue;
            }
            if (unsupportedDetail) unsupported(unsupportedDetail, unsupportedVersion);
            else if (!plugin) this.unclaimed.check(pid);
            if (!plugin) continue;
            if (!this.mayOpen(plugin)) continue;
            if (!(await openedForWrapper(plugin, pid, this.reading, this.refusalNotice))) continue;
            const reader = processesOf(currentOs()).openMemory(pid, peExePath);
            if ('refused' in reader) continue;
            const created = this.open(plugin, reader, emulated);
            if (!created) continue;
            this.pid = pid;
            this.plugin = plugin;
            this.session = created;
            this.announcer.announce({
                type: 'bridge:reading',
                gameId: plugin.gameId,
                program: path.basename(peExePath ?? processesOf(currentOs()).exePath(pid)),
                pid,
                buildId: buildIdOf(match),
            });
            return true;
        }
        return false;
    }
}

/** The failure to say for a child's 'error' event, or null when the child had started (it has a
 * pid): such an error, a signal that could not be delivered say, does not end the run. */
export function unstartedFailure(
    pid: number | undefined,
    command: string,
    err: { code?: string; message: string },
): { text: string; exit: number } | null {
    return pid === undefined ? startFailure(command, err) : null;
}

/** What to say when the game could not be started (FIRSTRUN-24): what went wrong in a
 * player's words, not a stack trace; the exit code the shell expects (127 not found, 126 not run). */
export function startFailure(
    command: string,
    err: { code?: string; message: string },
): { text: string; exit: number } {
    if (err.code === 'ENOENT') {
        const here = command.includes('/') ? '' : ` If it's in this folder, type ./${command}`;
        return { text: `Couldn't find ${command}.${here}`, exit: 127 };
    }
    if (err.code === 'EACCES')
        return {
            text: `${command} isn't allowed to run. If it's a file you downloaded, make it runnable first: chmod +x ${command}`,
            exit: 126,
        };
    return { text: `Couldn't start ${command}: ${err.message}`, exit: 126 };
}

/**
 * `mabel run -- <command> [args...]`
 * Spawns the game as a direct descendant so Yama `ptrace_scope=1` permits reading `/proc/<pid>/mem`
 * without root, `setcap`, or system-wide sysctl changes (C5). Resolves with the game's exit code.
 */
export async function runLaunchWrapper(
    cmdArgs: string[],
    endpoint: IpcEndpoint,
    reading: WrapperReading,
): Promise<number> {
    const { problems } = reading;
    if (endpoint.kind === 'none') {
        console.error(`mabel run: ${endpoint.why}`);
        return 2;
    }
    const socketPath = endpoint.path;
    const [command, ...rest] = cmdArgs;
    if (command === undefined) {
        console.error('Usage: mabel run -- <executable> [args...]');
        return 2;
    }
    const child = spawn(command, rest, {
        stdio: 'inherit',
        env: { ...process.env, MABEL_WRAPPED: '1' },
    });
    const forwardSig = (sig: NodeJS.Signals) => {
        if (!child.pid || child.exitCode !== null) return;
        try {
            child.kill(sig);
        } catch {
            /* Recovered: the game exited between the check and the signal. */
        }
    };
    process.on('SIGTERM', () => forwardSig('SIGTERM'));
    process.on('SIGINT', () => forwardSig('SIGINT'));

    let game: WrappedGame | null = null;
    const link = new DaemonLink(socketPath, () => {
        problems.relinked();
        game?.reannounce();
    });
    problems.attach(message => link.send(message));
    game = new WrappedGame(reading, link);
    const timer = setInterval(() => {
        link.keepConnected();
        if (child.pid)
            game.tick(child.pid).catch((e: unknown) =>
                console.error(`mabel run: ${e instanceof Error ? e.message : String(e)}`),
            );
    }, POLL_MS);

    return await new Promise<number>(resolve => {
        /* the game never started (no pid): say why, once, and end as the exit would; an error
         * after it started (a signal that can't be delivered) is not the end of the run */
        child.on('error', err => {
            const failure = unstartedFailure(child.pid, command, err);
            if (failure === null) return;
            console.error(`mabel run: ${failure.text}`);
            clearInterval(timer);
            game.stop();
            link.end();
            resolve(failure.exit);
        });
        child.on('exit', code => {
            clearInterval(timer);
            game.stop();
            link.end();
            resolve(code ?? 0);
        });
    });
}
