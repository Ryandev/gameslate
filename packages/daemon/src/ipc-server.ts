import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { STATE_LIMITS } from '@gameslate/sdk';
import { IpcMessageSchema, reportHandlerError, type IpcMessageParsed } from './boundaries.js';
import { readProcStat, type KnownWrapper, type ReadProcStat } from './launch-descent.js';

/** What a wrapper streams; its `bridge:hello` is the IPC server's own business. */
export type WrapperMessage = Exclude<IpcMessageParsed, { type: 'bridge:hello' }>;

export interface IpcHandlers {
    onMessage: (msg: WrapperMessage) => void;
    /** A wrapper disconnected after streaming this game: the game has stopped. */
    onGameGone: (gameId: string) => void;
}

/**
 * The Unix socket `gameslate run` launch wrappers stream game state over (C5): one JSON message
 * per line, owner-only (the directory is 0700, the socket 0600).
 */
/** The longest line a wrapper may send: one poll's state at its limit, plus room for the message's
 * own fields. A longer one is a broken or hostile sender, and the buffer would grow without end. */
export const MAX_IPC_LINE_CHARS = STATE_LIMITS.stateJsonChars + 64 * 1024;

/** The longest a unix socket's path may be, its terminating NUL included: 104 on macOS (and the
 * BSDs), 108 on Linux. A longer one fails `listen` with a bare EINVAL. */
function socketPathLimit(platform: NodeJS.Platform): number {
    return platform === 'darwin' || platform.endsWith('bsd') ? 104 : 108;
}

/** Why `socketPath` can't be listened on, naming the limit and the path, or null (#41). */
export function socketPathProblem(
    socketPath: string,
    platform: NodeJS.Platform = process.platform,
): string | null {
    const limit = socketPathLimit(platform);
    const bytes = Buffer.byteLength(socketPath);
    if (bytes < limit) return null;
    return `the socket path is ${bytes} bytes, past the ${limit - 1} a unix socket may have on ${platform}: ${socketPath} (set GAMESLATE_SOCK to a shorter one)`;
}

export class LaunchWrapperIpc {
    private server: net.Server | null = null;
    private readonly connections = new Set<net.Socket>();
    /* the wrapper each connection introduced itself as */
    private readonly introduced = new Map<net.Socket, KnownWrapper>();

    constructor(
        private readonly socketPath: string,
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
        const tooLong = socketPathProblem(this.socketPath);
        if (tooLong) throw new Error(tooLong);
        fs.mkdirSync(path.dirname(this.socketPath), { recursive: true, mode: 0o700 });
        try {
            if (fs.existsSync(this.socketPath)) fs.unlinkSync(this.socketPath);
        } catch {
            /* Already gone (another start raced us); listen() reports a real conflict. */
        }
        const server = net.createServer(conn => this.accept(conn));
        this.server = server;
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(this.socketPath, () => {
                try {
                    fs.chmodSync(this.socketPath, 0o600);
                } catch {
                    /* Belt and braces: the socket's directory is already 0700. */
                }
                resolve();
            });
        });
    }

    async stop(): Promise<void> {
        const server = this.server;
        if (!server) return;
        for (const sock of this.connections) sock.destroy();
        this.connections.clear();
        this.introduced.clear();
        await new Promise<void>(r => server.close(() => r()));
        this.server = null;
        try {
            if (fs.existsSync(this.socketPath)) fs.unlinkSync(this.socketPath);
        } catch {
            /* Already removed; the next start unlinks a stale socket anyway. */
        }
    }

    private accept(conn: net.Socket): void {
        this.connections.add(conn);
        let buffer = '';
        let streamedGameId: string | null = null;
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
            if (msg.type === 'bridge:state') streamedGameId = msg.gameId;
            this.handlers.onMessage(msg);
        };
        conn.on('data', chunk => {
            buffer += chunk.toString('utf8');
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
                    reportHandlerError('IPC message', e);
                }
            }
        });
        conn.on('close', () => {
            this.connections.delete(conn);
            this.introduced.delete(conn);
            if (streamedGameId) this.handlers.onGameGone(streamedGameId);
        });
    }
}
