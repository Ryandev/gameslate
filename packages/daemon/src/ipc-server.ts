import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { IpcMessageSchema, reportHandlerError, type IpcMessageParsed } from './boundaries.js';

export interface IpcHandlers {
    onMessage: (msg: IpcMessageParsed) => void;
    /** A wrapper disconnected after streaming this game: the game has stopped. */
    onGameGone: (gameId: string) => void;
}

/**
 * The Unix socket `gameslate run` launch wrappers stream game state over (C5): one JSON message
 * per line, owner-only (the directory is 0700, the socket 0600).
 */
export class LaunchWrapperIpc {
    private server: net.Server | null = null;
    private readonly connections = new Set<net.Socket>();

    constructor(
        private readonly socketPath: string,
        private readonly handlers: IpcHandlers,
    ) {}

    /** True while any wrapper is connected (the daemon's own /proc reader then stands aside). */
    hasBridge(): boolean {
        return this.connections.size > 0;
    }

    async start(): Promise<void> {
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
            if (parsed.data.type === 'bridge:state') streamedGameId = parsed.data.gameId;
            this.handlers.onMessage(parsed.data);
        };
        conn.on('data', chunk => {
            buffer += chunk.toString('utf8');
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
            if (streamedGameId) this.handlers.onGameGone(streamedGameId);
        });
    }
}
