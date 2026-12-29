import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { STATE_LIMITS } from '@gameslate/sdk';
import {
    IpcMessageSchema,
    reportHandlerError,
    type IpcMessageParsed,
} from './config/boundaries.js';
import { readProcStat, type KnownWrapper, type ReadProcStat } from './attach/launch-descent.js';

/** What a wrapper streams; its `bridge:hello` is the IPC server's own business. */
export type WrapperMessage = Exclude<IpcMessageParsed, { type: 'bridge:hello' }>;

/** The program a connection's wrapper last said it opened (`bridge:reading`), or null. */
export interface OpenedProgram {
    program: string;
    pid: number;
    buildId: string | null;
}

export interface IpcHandlers {
    /** `opened` is what the sending connection last said it opened: a state is read under that
     * program's answer, not the game's (SETTINGS-666). */
    onMessage: (msg: WrapperMessage, opened: OpenedProgram | null) => void;
    /** A wrapper disconnected after streaming this game: the game has stopped. */
    onGameGone: (gameId: string) => void;
    /** The last connected wrapper left. */
    onNoWrappers?: () => void;
}

/**
 * The Unix socket `gameslate run` launch wrappers stream game state over (C5): one JSON message
 * per line, owner-only (the directory is 0700, the socket 0600).
 */
/** The longest line a wrapper may send: one poll's state at its limit, plus room for the message's
 * own fields. A longer one is a broken or hostile sender, and the buffer would grow without end. */
export const MAX_IPC_LINE_CHARS = STATE_LIMITS.stateJsonChars + 64 * 1024;

/** Why `socketPath` can't be listened on, naming the limit and the path, or null (#41): `maxBytes`
 * is the OS's limit, its terminating NUL included, past which `listen` fails with a bare EINVAL. */
export function socketPathProblem(socketPath: string, maxBytes: number): string | null {
    const bytes = Buffer.byteLength(socketPath);
    if (bytes < maxBytes) return null;
    return `the socket path is ${bytes} bytes, past the ${maxBytes - 1} a unix socket may have here: ${socketPath} (set GAMESLATE_SOCK to a shorter one)`;
}

export class LaunchWrapperIpc {
    private server: net.Server | null = null;
    private readonly connections = new Set<net.Socket>();
    /* the wrapper each connection introduced itself as */
    private readonly introduced = new Map<net.Socket, KnownWrapper>();

    constructor(
        /** null: the OS has no endpoint, so there is nothing to listen on (OSDIR-05) */
        private readonly socketPath: string | null,
        private readonly handlers: IpcHandlers,
        private readonly readStat: ReadProcStat = readProcStat,
    ) {}

    /** True while any wrapper is connected (the daemon's own /proc reader then stands aside). */
    hasBridge(): boolean {
        return this.connections.size > 0;
    }

    /**
     * The wrappers connected now: only their descendants may be read. The socket is the user's
     * own (0600 in a 0700 folder), so a pid sent here comes from the player's own processes;
     * plugins have no sockets. Its start time is taken now, so a reused pid isn't trusted later.
     */
    wrappers(): KnownWrapper[] {
        return [...this.introduced.values()];
    }

    /** A connected wrapper hasn't said who it is (one from before `bridge:hello`, or one whose
     * hello is still on its way): what it launched is unknown. */
    hasUnintroduced(): boolean {
        return this.connections.size > this.introduced.size;
    }

    private introduce(conn: net.Socket, pid: number): void {
        const stat = this.readStat(pid);
        /* the wrapper exited before its hello was read: nothing of it to read */
        if (stat) this.introduced.set(conn, { pid, startTime: stat.startTime });
    }

    async start(): Promise<void> {
        const socketPath = this.socketPath;
        if (socketPath === null) return;
        fs.mkdirSync(path.dirname(socketPath), { recursive: true, mode: 0o700 });
        try {
            if (fs.existsSync(socketPath)) fs.unlinkSync(socketPath);
        } catch {
            /* Recovered: already gone (another start raced us); listen() reports a real conflict. */
        }
        const server = net.createServer(conn => this.accept(conn));
        this.server = server;
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(socketPath, () => {
                try {
                    fs.chmodSync(socketPath, 0o600);
                } catch {
                    /* Recovered: belt and braces: the socket's directory is already 0700. */
                }
                resolve();
            });
        });
    }

    async stop(): Promise<void> {
        const server = this.server;
        const socketPath = this.socketPath;
        if (!server || socketPath === null) return;
        for (const sock of this.connections) sock.destroy();
        this.connections.clear();
        this.introduced.clear();
        await new Promise<void>(r => server.close(() => r()));
        this.server = null;
        try {
            if (fs.existsSync(socketPath)) fs.unlinkSync(socketPath);
        } catch {
            /* Recovered: already removed; the next start unlinks a stale socket anyway. */
        }
    }

    private accept(conn: net.Socket): void {
        this.connections.add(conn);
        let buffer = '';
        /* a character's bytes may be split across two chunks: the decoder holds the part until the rest comes */
        const decoder = new StringDecoder('utf8');
        let streamedGameId: string | null = null;
        let opened: OpenedProgram | null = null;
        /* the line this wrapper last said a game isn't read: taken back when it disconnects, as its
         * game's exit ends the wrapper and no scan runs again (SHELL-33) */
        let unsupportedSaid: string | null = null;
        /* Once per connection: a broken wrapper sends many lines a second. */
        let warned = false;
        const handleLine = (line: string): void => {
            const parsed = IpcMessageSchema.safeParse(JSON.parse(line));
            if (!parsed.success) {
                if (!warned) {
                    warned = true;
                    console.warn(
                        `[gameslate] Ignoring malformed launch-wrapper message: ${parsed.error.issues[0]?.message ?? 'invalid'}`,
                    );
                }
                return;
            }
            const msg = parsed.data;
            if (msg.type === 'bridge:hello') return this.introduce(conn, msg.pid);
            /* the line is raised by a wrapper that introduced itself with a live pid, not by any
             * process that can open the socket (REPORTS-31) */
            if (msg.type === 'bridge:reading-stopped' && !this.introduced.has(conn)) {
                if (!warned) {
                    warned = true;
                    console.warn(
                        '[gameslate] Ignoring a stopped-reading message from a connection that is no known launch wrapper',
                    );
                }
                return;
            }
            if (msg.type === 'bridge:state' || msg.type === 'bridge:reading')
                streamedGameId = msg.gameId;
            if (msg.type === 'bridge:reading')
                opened = { program: msg.program, pid: msg.pid, buildId: msg.buildId };
            if (msg.type === 'bridge:unsupported') unsupportedSaid = msg.detail;
            else if (msg.type === 'bridge:unsupported-gone' && msg.detail === unsupportedSaid)
                unsupportedSaid = null;
            this.handlers.onMessage(msg, opened);
        };
        conn.on('data', chunk => {
            buffer += decoder.write(chunk);
            if (
                buffer.length > MAX_IPC_LINE_CHARS &&
                !buffer.slice(0, MAX_IPC_LINE_CHARS + 1).includes('\n')
            ) {
                console.warn(
                    `[gameslate] Closing a launch-wrapper connection: a line longer than any state (over ${MAX_IPC_LINE_CHARS} characters)`,
                );
                conn.destroy();
                return;
            }
            let nl = buffer.indexOf('\n');
            while (nl !== -1) {
                const line = buffer.slice(0, nl).trim();
                buffer = buffer.slice(nl + 1);
                nl = buffer.indexOf('\n');
                if (!line) continue;
                try {
                    handleLine(line);
                } catch (e) {
                    /* Reported: reportHandlerError drops a SyntaxError quietly (a line that is not JSON, but
                     * also a SyntaxError thrown inside the handler) and logs any other failure; the
                     * connection keeps serving the next line */
                    reportHandlerError('IPC message', e);
                }
            }
        });
        conn.on('close', () => {
            this.connections.delete(conn);
            this.introduced.delete(conn);
            if (streamedGameId) this.handlers.onGameGone(streamedGameId);
            if (this.connections.size === 0) this.handlers.onNoWrappers?.();
            if (unsupportedSaid !== null)
                this.handlers.onMessage(
                    { type: 'bridge:unsupported-gone', detail: unsupportedSaid },
                    opened,
                );
        });
    }
}
