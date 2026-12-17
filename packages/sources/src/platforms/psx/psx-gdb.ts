import net from 'node:net';
import createDebug from 'debug';
import { monotonicMs } from '../../clock.js';
import {
    NetcmdBurstTooBigError,
    NetcmdReplyError,
    NetcmdUnansweredError,
    type NetcmdRam,
    type NetcmdRead,
    type RamLink,
    type ReadReply,
} from '../common/netcmd-link.js';

/*
 * DuckStation's GDB server, as GameSlate reads the PlayStation's RAM through it
 * (docs/specs/duckstation.md). Only `m` reads of main RAM and one `c` go out (DUCK-01, 03), only
 * to this machine (DUCK-02), and every reply is checked before its bytes are used (DUCK-04).
 * DuckStation handles packets on its emulation thread between frames, in the order they came.
 */

const log = createDebug('gameslate:gdb');

/** DuckStation's `GDBServerPort` default. */
export const GDB_DEFAULT_PORT = 2345;
/** The most one `m` asks for: DuckStation's MAX_MEMORY_READ_SIZE. */
export const GDB_READ_MAX_BYTES = 8 * 1024;
/** The most reply text left unanswered at once: DuckStation closes a client whose replies
 * overflow its 64 KB send buffer (DUCK-05). */
export const GDB_IN_FLIGHT_REPLY_BYTES = 32 * 1024;
/** The most reply text one burst may bring back (DUCK-05). */
export const GDB_BURST_REPLY_BYTES = 256 * 1024;
/** How long a burst may take before it fails (DUCK-05): DuckStation answers within a frame or
 * two, so this is headroom for a loaded machine. */
export const GDB_REPLY_TIMEOUT_MS = 1000;
/** How long a connect may take; Windows retries a refused loopback connect for about 2 s. */
export const GDB_CONNECT_TIMEOUT_MS = 1000;
/** The least time between two connects (DUCK-06): each one pauses the game for a moment. It
 * doubles with each connection dropped, up to GDB_RECONNECT_MAX_MS. */
export const GDB_RECONNECT_MS = 1200;

const LOOPBACK = '127.0.0.1';
/** Where the PlayStation's main RAM starts as `m` reaches it: KSEG0. */
export const PSX_KSEG0_RAM = 0x8000_0000;
const PSX_RAM_END = PSX_KSEG0_RAM + 0x20_0000;
/* "$", "#" and the two checksum digits */
const FRAME_BYTES = 4;

/** Refuses any packet that isn't the one continue or a read of main RAM's at most 8 KB
 * (DUCK-01, 03), checked at the one place that sends. */
export function assertAllowedPacket(body: string): void {
    if (body === 'c') return;
    const m = /^m(80[01][0-9a-f]{5}),([1-9a-f][0-9a-f]{0,3})$/.exec(body);
    const address = m?.[1] ? parseInt(m[1], 16) : NaN;
    const length = m?.[2] ? parseInt(m[2], 16) : NaN;
    if (!(length <= GDB_READ_MAX_BYTES && address + length <= PSX_RAM_END)) {
        throw new Error(`GameSlate never sends DuckStation "${body.slice(0, 40)}"`);
    }
}

/** A packet's frame: `$body#` and its checksum, the sum of its bytes modulo 256. */
export function framePacket(body: string): string {
    return `$${body}#${checksumOf(body)}`;
}

function checksumOf(body: string): string {
    let sum = 0;
    for (let i = 0; i < body.length; i++) sum = (sum + body.charCodeAt(i)) & 0xff;
    return sum.toString(16).padStart(2, '0');
}

/** The `m` packets for a read, each at most GDB_READ_MAX_BYTES, refused when the read would
 * leave main RAM (DUCK-03). */
export function readPackets(
    ram: NetcmdRam,
    read: NetcmdRead,
): Array<{ body: string; bytes: number }> {
    const { offset, length } = read;
    if (
        ram.command !== 'gdb-m' ||
        ram.base !== PSX_KSEG0_RAM ||
        ram.base + ram.bytes > PSX_RAM_END
    ) {
        throw new RangeError("DuckStation's GDB server reads only the PlayStation's main RAM");
    }
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 1) {
        throw new RangeError(`a read of ${length} bytes at ${offset} isn't one`);
    }
    if (offset + length > ram.bytes) {
        throw new RangeError(
            `a read of ${length} bytes at 0x${offset.toString(16)} passes the end of RAM (${ram.bytes} bytes)`,
        );
    }
    const out: Array<{ body: string; bytes: number }> = [];
    for (let at = offset; at < offset + length; at += GDB_READ_MAX_BYTES) {
        const bytes = Math.min(GDB_READ_MAX_BYTES, offset + length - at);
        out.push({ body: `m${(ram.base + at).toString(16)},${bytes.toString(16)}`, bytes });
    }
    return out;
}

/** What one packet from DuckStation says (DUCK-04). */
export type GdbReply =
    | { kind: 'bytes'; bytes: Uint8Array }
    | { kind: 'unreadable' }
    | { kind: 'stop' }
    | { kind: 'malformed' };

/** A whole packet's body as a reply: hex bytes, `E00` (DuckStation couldn't read there), a stop
 * notice, or anything else, malformed (`E01` says DuckStation refused GameSlate's packet). */
export function parseReplyBody(body: string): GdbReply {
    if (body === 'E00') return { kind: 'unreadable' };
    if (/^[ST][0-9a-f]{2}/.test(body)) return { kind: 'stop' };
    if (body.length === 0 || body.length % 2 !== 0 || !/^[0-9a-f]+$/.test(body)) {
        return { kind: 'malformed' };
    }
    const bytes = new Uint8Array(body.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
    return { kind: 'bytes', bytes };
}

/* the longest packet GameSlate's packets bring back: an 8 KB read's hex, framed */
const LONGEST_PACKET = 2 * GDB_READ_MAX_BYTES + FRAME_BYTES;

/**
 * Cuts DuckStation's stream into packets: the `+` it sends before each reply (and alone for `c`)
 * is skipped, a `$…#xx` with the right checksum is a packet, and anything else (a `-`, a bad
 * checksum, bytes outside a packet) is malformed (DUCK-04). Text is held until its packet is
 * whole.
 */
export class GdbStream {
    private text = '';

    /** The packets `chunk` completes, in order; one 'malformed' last when the stream stops
     * making sense. */
    push(chunk: string): GdbReply[] {
        this.text += chunk;
        const out: GdbReply[] = [];
        for (;;) {
            this.text = this.text.replace(/^\++/, '');
            if (this.text.length === 0) return out;
            if (!this.text.startsWith('$')) return [...out, { kind: 'malformed' }];
            const end = this.text.indexOf('#');
            if (end < 0 || this.text.length < end + 3) {
                return this.text.length > LONGEST_PACKET ? [...out, { kind: 'malformed' }] : out;
            }
            const body = this.text.slice(1, end);
            const sum = this.text.slice(end + 1, end + 3);
            this.text = this.text.slice(end + 3);
            if (sum !== checksumOf(body)) return [...out, { kind: 'malformed' }];
            out.push(parseReplyBody(body));
        }
    }
}

interface Pending {
    /* every read's packets, in order, with the read each is part of */
    readonly packets: ReadonlyArray<{ body: string; bytes: number; read: number }>;
    readonly replies: Array<Uint8Array | 'unreadable'>;
    sent: number;
    inFlightBytes: number;
    readonly reads: number;
    readonly resolve: (replies: ReadReply[]) => void;
    readonly reject: (e: Error) => void;
    readonly timer: NodeJS.Timeout;
}

/** GameSlate is waiting before it connects again, after DuckStation sent what it didn't ask for
 * (DUCK-06): a fault, said with its reason, not DuckStation being away. */
export class GdbBackoffError extends Error {}

/** How the client opens its connection (replaced in tests). */
export type GdbConnect = (port: number) => net.Socket;

const connectLoopback: GdbConnect = port => net.connect({ host: LOOPBACK, port });

/** The longest wait between connects, once they keep being dropped (DUCK-06). */
export const GDB_RECONNECT_MAX_MS = 60_000;

/**
 * One connection to DuckStation's GDB server, kept while it lasts (DUCK-06). Connecting pauses the
 * game, so `c` follows at once and never again. A burst that times out fails but keeps the
 * connection, its owed replies skipped as they come (DUCK-05); only a reply that isn't one drops
 * it (DUCK-04), and a dropped connection is made again only on a later `open`, after a wait that
 * doubles while connections keep being dropped.
 */
export class GdbClient {
    private socket: net.Socket | null = null;
    private connecting: Promise<net.Socket> | null = null;
    private lastConnectAt = -Infinity;
    /* connections dropped since a burst was last answered */
    private drops = 0;
    private pending: Pending | null = null;
    /* the size of each reply still owed to bursts that timed out, in order: skipped as they
     * come, and counted against the in-flight bound (DUCK-05) */
    private readonly owed: number[] = [];
    private owedBytes = 0;
    /* why the last connection was dropped (counts and packets, never a reply's text) */
    private lastDrop: string | null = null;
    private stream = new GdbStream();
    /* close() was called: a connect still under way is ended when it lands */
    private closed = false;

    constructor(
        private readonly port: number,
        private readonly opts: {
            connect?: GdbConnect;
            now?: () => number;
            replyTimeoutMs?: number;
            connectTimeoutMs?: number;
        } = {},
    ) {}

    /** A link over the connection, connecting first when there's none. Closing the link leaves
     * the connection open; `close()` on the client ends it. */
    async open(): Promise<RamLink> {
        await this.connection();
        return { burst: (ram, reads) => this.burst(ram, reads), close: () => undefined };
    }

    /** Ends the connection (DuckStation resumes the game if it was running when GameSlate
     * connected). */
    close(): void {
        this.closed = true;
        this.end(new NetcmdUnansweredError('the connection was closed'));
    }

    /** How long after the last connect another may be made (DUCK-06). */
    get reconnectWaitMs(): number {
        return Math.min(GDB_RECONNECT_MAX_MS, GDB_RECONNECT_MS * 2 ** this.drops);
    }

    private now(): number {
        return (this.opts.now ?? monotonicMs)();
    }

    private async connection(): Promise<net.Socket> {
        if (this.closed) throw new NetcmdUnansweredError('the connection was closed');
        if (this.socket) return this.socket;
        if (this.connecting) return this.connecting;
        if (this.now() - this.lastConnectAt < this.reconnectWaitMs) {
            /* a wait GameSlate chose is said with its reason, never taken for DuckStation not there */
            if (this.lastDrop) {
                throw new GdbBackoffError(
                    `DuckStation's GDB server sent what GameSlate didn't ask for (${this.lastDrop}); trying again within ${Math.ceil(this.reconnectWaitMs / 1000)} s`,
                );
            }
            throw new NetcmdUnansweredError('DuckStation was connected to a moment ago');
        }
        this.lastConnectAt = this.now();
        this.connecting = this.connectOnce().finally(() => {
            this.connecting = null;
        });
        return this.connecting;
    }

    private connectOnce(): Promise<net.Socket> {
        const socket = (this.opts.connect ?? connectLoopback)(this.port);
        return new Promise<net.Socket>((resolve, reject) => {
            const fail = (e: Error) => {
                clearTimeout(timer);
                socket.destroy();
                reject(e);
            };
            const timer = setTimeout(
                () => fail(new NetcmdUnansweredError("DuckStation's GDB server didn't answer")),
                this.opts.connectTimeoutMs ?? GDB_CONNECT_TIMEOUT_MS,
            );
            socket.once('error', e => fail(new NetcmdUnansweredError(e.message)));
            socket.once('connect', () => {
                clearTimeout(timer);
                if (this.closed)
                    return fail(new NetcmdUnansweredError('the connection was closed'));
                socket.removeAllListeners('error');
                socket.setNoDelay(true);
                this.stream = new GdbStream();
                this.owed.length = 0;
                this.owedBytes = 0;
                /* a socket already replaced says nothing about the one in use */
                const current = () => this.socket === socket;
                socket.on('data', chunk => {
                    if (current()) this.onData(socket, chunk.toString('latin1'));
                });
                socket.on('error', e => {
                    if (current()) this.end(new NetcmdUnansweredError(e.message));
                });
                socket.on('close', () => {
                    if (current())
                        this.end(new NetcmdUnansweredError('DuckStation closed the connection'));
                });
                this.socket = socket;
                /* connecting paused the game: resume it, once (DUCK-06) */
                this.send(socket, 'c');
                resolve(socket);
            });
        });
    }

    /** Sends every read, at most GDB_IN_FLIGHT_REPLY_BYTES unanswered at a time, and gives
     * their replies in order. Throws NetcmdBurstTooBigError, before sending, when the replies
     * wouldn't fit (DUCK-05). */
    private burst(ram: NetcmdRam, reads: readonly NetcmdRead[]): Promise<ReadReply[]> {
        const packets = reads.flatMap((r, read) => readPackets(ram, r).map(p => ({ ...p, read })));
        const replyBytes = packets.reduce((sum, p) => sum + replyBytesOf(p.bytes), 0);
        if (replyBytes > GDB_BURST_REPLY_BYTES) {
            throw new NetcmdBurstTooBigError(
                `${reads.length} reads would bring back ${replyBytes} bytes of replies, over ${GDB_BURST_REPLY_BYTES}`,
            );
        }
        const socket = this.socket;
        if (!socket)
            return Promise.reject(new NetcmdUnansweredError('not connected to DuckStation'));
        if (this.pending) return Promise.reject(new Error('one burst at a time'));
        if (reads.length === 0) return Promise.resolve([]);
        return new Promise<ReadReply[]>((resolve, reject) => {
            const timer = setTimeout(
                () => this.timeOut(),
                this.opts.replyTimeoutMs ?? GDB_REPLY_TIMEOUT_MS,
            );
            this.pending = {
                packets,
                replies: [],
                sent: 0,
                inFlightBytes: 0,
                reads: reads.length,
                resolve,
                reject,
                timer,
            };
            this.sendMore(socket);
        });
    }

    /* DUCK-05: the burst fails, the connection stays, and what it still owes is skipped */
    private timeOut(): void {
        const p = this.pending;
        if (!p) return;
        this.pending = null;
        for (const owed of p.packets.slice(p.replies.length, p.sent)) {
            const bytes = replyBytesOf(owed.bytes);
            this.owed.push(bytes);
            this.owedBytes += bytes;
        }
        p.reject(
            new NetcmdUnansweredError(
                `DuckStation answered ${p.replies.length} of ${p.packets.length} reads in time`,
            ),
        );
    }

    private sendMore(socket: net.Socket): void {
        const p = this.pending;
        if (!p) return;
        for (let next = p.packets[p.sent]; next; next = p.packets[p.sent]) {
            const bytes = replyBytesOf(next.bytes);
            const unanswered = this.owedBytes + p.inFlightBytes;
            if (unanswered > 0 && unanswered + bytes > GDB_IN_FLIGHT_REPLY_BYTES) return;
            p.inFlightBytes += bytes;
            p.sent++;
            this.send(socket, next.body);
        }
    }

    private send(socket: net.Socket, body: string): void {
        assertAllowedPacket(body);
        socket.write(framePacket(body), 'latin1');
    }

    private onData(socket: net.Socket, chunk: string): void {
        for (const reply of this.stream.push(chunk)) {
            /* the player paused or resumed: theirs to undo, never GameSlate's (DUCK-06) */
            if (reply.kind === 'stop') continue;
            if (reply.kind === 'malformed') {
                return this.drop(
                    new NetcmdReplyError("a reply that isn't a packet GameSlate asked for"),
                );
            }
            const owed = this.owed.shift();
            if (owed !== undefined) {
                this.owedBytes -= owed;
                continue;
            }
            const p = this.pending;
            const expected = p?.packets[p.replies.length];
            if (!p || !expected || p.replies.length >= p.sent) {
                return this.drop(new NetcmdReplyError('a reply nothing asked for'));
            }
            if (reply.kind === 'bytes' && reply.bytes.length !== expected.bytes) {
                return this.drop(
                    new NetcmdReplyError(
                        `DuckStation answered ${reply.bytes.length} bytes of ${expected.bytes} at ${expected.body}`,
                    ),
                );
            }
            p.replies.push(reply.kind === 'unreadable' ? 'unreadable' : reply.bytes);
            p.inFlightBytes -= replyBytesOf(expected.bytes);
            if (p.replies.length === p.packets.length) {
                this.finish(p);
                continue;
            }
        }
        this.sendMore(socket);
    }

    private finish(p: Pending): void {
        clearTimeout(p.timer);
        this.pending = null;
        this.drops = 0;
        this.lastDrop = null;
        const parts: Array<Array<Uint8Array | 'unreadable'>> = Array.from(
            { length: p.reads },
            () => [],
        );
        p.packets.forEach((packet, i) => {
            const reply = p.replies[i];
            const part = parts[packet.read];
            if (!reply || !part) throw new Error('DuckStation reply count out of step');
            part.push(reply);
        });
        p.resolve(parts.map(joinParts));
    }

    /* DUCK-04: a stream that stopped lining up can't be trusted again, so the connection goes,
     * and the next one waits longer (DUCK-06) */
    private drop(e: Error): void {
        log('%s', e.message);
        this.drops++;
        this.lastDrop = e.message;
        this.end(e);
    }

    private end(e: Error): void {
        const p = this.pending;
        this.pending = null;
        if (p) {
            clearTimeout(p.timer);
            p.reject(e);
        }
        const socket = this.socket;
        this.socket = null;
        socket?.destroy();
    }
}

/* the reply text a packet reading `bytes` brings back, its `+` ack included */
const replyBytesOf = (bytes: number): number => 2 * bytes + FRAME_BYTES + 1;

/* A read's packets' replies as one: its bytes, or no memory when any part couldn't be read. */
function joinParts(parts: ReadonlyArray<Uint8Array | 'unreadable'>): ReadReply {
    const bytes: Uint8Array[] = [];
    for (const part of parts) {
        if (part === 'unreadable') return { kind: 'no-memory' };
        bytes.push(part);
    }
    const out = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0));
    let at = 0;
    for (const b of bytes) {
        out.set(b, at);
        at += b.length;
    }
    return { kind: 'bytes', bytes: out };
}
