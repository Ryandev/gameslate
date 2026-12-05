import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import {
    LinuxProcMemoryReader,
    openPluginSession,
    type GamePlugin,
    type N64Rom,
    type PluginSession,
} from '@gameslate/sources';
import type { IpcMessage } from './boundaries.js';
import { matchPluginForPid } from './process-match.js';

const POLL_MS = 200;

/** `ppid` from a `/proc/<pid>/stat` line (the command name in parentheses may contain spaces). */
export function parentPidFromStat(stat: string): number | null {
    const rparen = stat.lastIndexOf(')');
    if (rparen === -1) return null;
    const ppid = Number(stat.slice(rparen + 2).split(' ')[1]);
    return Number.isInteger(ppid) ? ppid : null;
}

/** Every descendant of rootPid, breadth first, given each process's children. */
export function descendantPids(rootPid: number, children: ReadonlyMap<number, number[]>): number[] {
    const result: number[] = [];
    const queue = [rootPid];
    for (let cur = queue.shift(); cur !== undefined; cur = queue.shift()) {
        for (const child of children.get(cur) ?? []) {
            result.push(child);
            queue.push(child);
        }
    }
    return result;
}

function readChildrenMap(): Map<number, number[]> {
    const children = new Map<number, number[]>();
    let entries: string[];
    try {
        entries = fs.readdirSync('/proc');
    } catch {
        /* No /proc (not Linux): no descendants to find. */
        return children;
    }
    for (const entry of entries) {
        if (!/^\d+$/.test(entry)) continue;
        const pid = Number(entry);
        let ppid: number | null;
        try {
            ppid = parentPidFromStat(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'));
        } catch {
            /* The process exited mid-scan. */
            continue;
        }
        if (ppid === null) continue;
        children.set(ppid, [...(children.get(ppid) ?? []), pid]);
    }
    return children;
}

/** The wrapper's connection to the daemon; reconnects on the next send after a daemon restart. */
class DaemonLink {
    private sock: net.Socket | null = null;

    constructor(private readonly socketPath: string) {
        this.connect();
    }

    send(msg: IpcMessage): void {
        if (!this.sock) this.connect();
        if (!this.sock || this.sock.destroyed) return;
        try {
            this.sock.write(JSON.stringify(msg) + '\n');
        } catch {
            /* Daemon restarting: the socket's 'close' handler reconnects and state resends. */
        }
    }

    end(): void {
        this.sock?.end();
    }

    private connect(): void {
        if (this.sock) return;
        const sock = net.createConnection(this.socketPath);
        sock.on('connect', () => {
            this.sock = sock;
        });
        sock.on('error', () => {
            this.sock?.destroy();
            this.sock = null;
        });
        sock.on('close', () => {
            this.sock = null;
        });
    }
}

/** Finds the game among the wrapped process and its descendants, then streams its state. */
class WrappedGame {
    private pid: number | null = null;
    private plugin: GamePlugin | null = null;
    private session: PluginSession | null = null;
    private lastOpenError: string | null = null;

    constructor(
        private readonly plugins: readonly GamePlugin[],
        private readonly link: DaemonLink,
    ) {}

    tick(rootPid: number): void {
        if (this.session && this.pid !== null) this.poll();
        else this.scan(rootPid);
    }

    stop(): void {
        this.session?.close();
        this.session = null;
        if (this.plugin) this.link.send({ type: 'bridge:stopped', gameId: this.plugin.gameId });
        this.pid = null;
        this.plugin = null;
    }

    private poll(): void {
        if (this.pid !== null && !fs.existsSync(`/proc/${this.pid}`)) {
            this.stop();
            return;
        }
        const state = this.session?.poll();
        if (!state || !this.plugin) return;
        this.link.send({
            type: 'bridge:state',
            gameId: this.plugin.gameId,
            stateSchemaVersion: this.plugin.stateSchemaVersion,
            capabilities: this.plugin.capabilities,
            state,
        });
    }

    /*
     * A plugin that fails to start (or an emulated game whose RAM can't be pinned down) is told to
     * the player once, not every tick, and retried: it may be a passing state of the game.
     */
    private open(
        plugin: GamePlugin,
        reader: LinuxProcMemoryReader,
        n64Rom: N64Rom | undefined,
    ): PluginSession | null {
        try {
            return openPluginSession(plugin, reader, n64Rom);
        } catch (e) {
            const detail = `${plugin.gameId}: ${e instanceof Error ? e.message : String(e)}`;
            if (detail !== this.lastOpenError)
                this.link.send({ type: 'bridge:unsupported', detail });
            this.lastOpenError = detail;
            return null;
        }
    }

    /* A verified build id is required; a game with an unknown build is reported, never read. */
    private scan(rootPid: number): void {
        for (const pid of [rootPid, ...descendantPids(rootPid, readChildrenMap())]) {
            const { plugin, peExePath, n64Rom, unsupportedDetail } = matchPluginForPid(
                pid,
                this.plugins,
            );
            if (unsupportedDetail)
                this.link.send({ type: 'bridge:unsupported', detail: unsupportedDetail });
            if (!plugin) continue;
            const reader = LinuxProcMemoryReader.open(pid, peExePath);
            if (!reader) continue;
            const created = this.open(plugin, reader, n64Rom);
            if (!created) continue;
            this.pid = pid;
            this.plugin = plugin;
            this.session = created;
            return;
        }
    }
}

/**
 * `gameslate run -- <command> [args...]`
 * Spawns the game as a direct descendant so Yama `ptrace_scope=1` permits reading `/proc/<pid>/mem`
 * without root, `setcap`, or system-wide sysctl changes (C5). Resolves with the game's exit code.
 */
export async function runLaunchWrapper(
    cmdArgs: string[],
    socketPath: string,
    plugins: readonly GamePlugin[],
): Promise<number> {
    const [command, ...rest] = cmdArgs;
    if (command === undefined) {
        console.error('Usage: gameslate run -- <executable> [args...]');
        return 2;
    }
    const child = spawn(command, rest, {
        stdio: 'inherit',
        env: { ...process.env, GAMESLATE_WRAPPED: '1' },
    });
    const forwardSig = (sig: NodeJS.Signals) => {
        if (!child.pid || child.exitCode !== null) return;
        try {
            child.kill(sig);
        } catch {
            /* The game exited between the check and the signal. */
        }
    };
    process.on('SIGTERM', () => forwardSig('SIGTERM'));
    process.on('SIGINT', () => forwardSig('SIGINT'));

    const link = new DaemonLink(socketPath);
    const game = new WrappedGame(plugins, link);
    const timer = setInterval(() => {
        if (child.pid) game.tick(child.pid);
    }, POLL_MS);

    return await new Promise<number>(resolve => {
        child.on('exit', code => {
            clearInterval(timer);
            game.stop();
            link.end();
            resolve(code ?? 0);
        });
    });
}
