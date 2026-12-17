import dgram from 'node:dgram';
import createDebug from 'debug';
import { z } from 'zod';

/*
 * RetroArch's network commands (`network_cmd_enable`, UDP), as GameSlate reads a console's RAM
 * through them (docs/specs/netcmd.md). Only three commands are ever sent (NETCMD-01), only to this
 * machine (NETCMD-02), each read bounded to the console's RAM (NETCMD-03), and every reply is
 * checked before its bytes are used (NETCMD-04). RetroArch answers every queued command once a
 * frame, on the socket that sent it, with the bytes as three characters each in one datagram.
 */

const log = createDebug('gameslate:netcmd');

/** RetroArch's `network_cmd_port` default. */
export const NETCMD_DEFAULT_PORT = 55355;
/** The most one read asks for: RetroArch master's cap (`COMMAND_READ_NBYTES_MAX`); 1.22.2
 * answers up to ~21 KB, its reply having to fit one datagram. */
export const NETCMD_READ_MAX_BYTES = 16 * 1024;
/** The most reply text one burst may bring back (about 85 KB of RAM at three characters a
 * byte), and never more than half the receive buffer the system granted (NETCMD-05). */
export const NETCMD_BURST_REPLY_BYTES = 256 * 1024;
/** How long a burst's replies may take: RetroArch answers within a frame, so this is headroom
 * for a loaded machine. */
export const NETCMD_REPLY_TIMEOUT_MS = 250;

const LOOPBACK = '127.0.0.1';
const MAX_DATAGRAM_BYTES = 65_507;
/* the most of a reply that isn't the bytes: "READ_CORE_MEMORY ffffffff" and a newline */
const REPLY_HEADER_BYTES = 32;
const RECEIVE_BUFFER_BYTES = 4 * NETCMD_BURST_REPLY_BYTES;

/** The commands GameSlate sends, and no others (NETCMD-01): `GET_STATUS` crashes RetroArch
 * 1.22.2, and every other command changes something. */
export const NETCMD_COMMANDS = ['VERSION', 'READ_CORE_MEMORY', 'READ_CORE_RAM'] as const;
export type NetcmdReadCommand = 'READ_CORE_MEMORY' | 'READ_CORE_RAM';
/** How a read reaches a console's RAM: one of RetroArch's commands, or DuckStation's GDB `m`
 * (psx/psx-gdb.ts). Each link refuses the other's. */
export type RamReadCommand = NetcmdReadCommand | 'gdb-m';

/* Every datagram sent matches this, checked at the one place that sends. */
const ALLOWED_DATAGRAM = /^(?:VERSION|READ_CORE_(?:MEMORY|RAM) [0-9a-f]{1,8} [1-9][0-9]{0,4})$/;

/** A console's RAM as a read command reaches it: the command, the address its first byte answers
 * at, and how many bytes it has. */
export interface NetcmdRam {
    readonly command: RamReadCommand;
    readonly base: number;
    readonly bytes: number;
    /** offsets where the core's memory regions meet (rcheevos splits a console's RAM into
     * regions, and 1.22.2's READ_CORE_RAM reads past a region's end): no read crosses one */
    readonly seams?: readonly number[];
}

/** A read of `length` bytes, `offset` bytes into the console's RAM. */
export interface NetcmdRead {
    readonly offset: number;
    readonly length: number;
}

/** RetroArch didn't answer (it isn't running, its port is off, or replies were lost). */
export class NetcmdUnansweredError extends Error {}
/** A reply that isn't what was asked: never decoded (NETCMD-04). */
export class NetcmdReplyError extends Error {}
/** A burst bigger than one frame's worth of replies: the plugin reads too much (NETCMD-05). */
export class NetcmdBurstTooBigError extends Error {}

/** The reply text a read brings back, header and newline included. */
export const replyBytesOf = (read: NetcmdRead): number => REPLY_HEADER_BYTES + 3 * read.length;

/** The datagram for a read, refused when it would pass RAM's end or ask too much (NETCMD-03). */
export function readCommandText(ram: NetcmdRam, read: NetcmdRead): string {
    const { offset, length } = read;
    if (ram.command === 'gdb-m') {
        throw new RangeError("RetroArch's commands never read through DuckStation's GDB server");
    }
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 1) {
        throw new RangeError(`a read of ${length} bytes at ${offset} isn't one`);
    }
    if (length > NETCMD_READ_MAX_BYTES) {
        throw new RangeError(`a read of ${length} bytes is over ${NETCMD_READ_MAX_BYTES}`);
    }
    if (offset + length > ram.bytes) {
        throw new RangeError(
            `a read of ${length} bytes at 0x${offset.toString(16)} passes the end of RAM (${ram.bytes} bytes)`,
        );
    }
    const seam = ram.seams?.find(at => offset < at && at < offset + length);
    if (seam !== undefined) {
        throw new RangeError(
            `a read of ${length} bytes at 0x${offset.toString(16)} crosses the region seam at 0x${seam.toString(16)}`,
        );
    }
    return `${ram.command} ${(ram.base + offset).toString(16)} ${length}`;
}

/** Refuses any datagram that isn't one of the three commands in their one form (NETCMD-01). */
export function assertAllowedCommand(text: string): void {
    if (!ALLOWED_DATAGRAM.test(text)) {
        throw new Error(`GameSlate never sends RetroArch "${text.slice(0, 40)}"`);
    }
}

const ReplyText = z.string().max(MAX_DATAGRAM_BYTES);
const VERSION_REPLY = /^[0-9]{1,3}\.[0-9]{1,3}(?:\.[0-9]{1,3})?\n?$/;
const READ_REPLY =
    /^(READ_CORE_MEMORY|READ_CORE_RAM) ([0-9a-f]{1,8})((?: [0-9A-F]{2})*| -1(?: [ -~]*)?)\n?$/;

/** What a read's reply says: the bytes, or that the core has nothing at that address. */
export type ReadReply = { kind: 'bytes'; bytes: Uint8Array } | { kind: 'no-memory' };

/** A read reply's header ("READ_CORE_RAM 3c998") and what it says; null when it isn't a read
 * reply at all. */
export function parseReadReply(text: string): { header: string; reply: ReadReply } | null {
    const m = READ_REPLY.exec(text);
    if (!m?.[1] || !m[2] || m[3] === undefined) return null;
    const header = `${m[1]} ${m[2]}`;
    const body = m[3];
    if (body.startsWith(' -1')) return { header, reply: { kind: 'no-memory' } };
    const bytes = new Uint8Array(body.length / 3);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(body.slice(i * 3 + 1, i * 3 + 3), 16);
    }
    return { header, reply: { kind: 'bytes', bytes } };
}

interface Burst {
    expected: Array<{ header: string; length: number }>;
    replies: ReadReply[];
    resolve: (replies: ReadReply[]) => void;
    reject: (e: Error) => void;
}

/** A way to an emulator's RAM: a burst of reads, answered in order. */
export interface RamLink {
    burst(ram: NetcmdRam, reads: readonly NetcmdRead[]): Promise<ReadReply[]>;
    close(): void;
}

/**
 * One try's socket, bound to this machine on its own port, so a late reply to an earlier try
 * can't land in this one (NETCMD-06). A burst's reads go out together, and RetroArch answers
 * them in the order they came, so replies are matched by place; a lost or out-of-place one
 * fails the whole burst, which is tried again whole, on a new socket (NETCMD-05).
 */
export class NetcmdTry implements RamLink {
    private burstNow: Burst | null = null;
    private versionWaiter: ((text: string) => void) | null = null;
    private failure: Error | null = null;
    private closed = false;

    private constructor(
        private readonly socket: dgram.Socket,
        private readonly port: number,
        private readonly timeoutMs: number,
        /** the most reply text one burst may bring back here */
        readonly burstReplyBytes: number,
    ) {
        socket.on('message', (message, from) => this.onMessage(message, from));
        socket.on('error', e => this.fail(new NetcmdUnansweredError(e.message)));
    }

    static async open(port: number, timeoutMs = NETCMD_REPLY_TIMEOUT_MS): Promise<NetcmdTry> {
        const socket = dgram.createSocket('udp4');
        await new Promise<void>((resolve, reject) => {
            socket.once('error', reject);
            socket.bind(0, LOOPBACK, () => {
                socket.off('error', reject);
                resolve();
            });
        });
        socket.setRecvBufferSize(RECEIVE_BUFFER_BYTES);
        /* Linux caps the buffer at rmem_max and counts more than the payload against it */
        const granted = socket.getRecvBufferSize();
        return new NetcmdTry(
            socket,
            port,
            timeoutMs,
            Math.min(NETCMD_BURST_REPLY_BYTES, Math.floor(granted / 2)),
        );
    }

    /** The address its socket is bound to: this machine's loopback (NETCMD-02). */
    get boundAddress(): string {
        return this.socket.address().address;
    }

    /** RetroArch's version, or null when nothing answers. */
    async version(): Promise<string | null> {
        const reply = new Promise<string | null>(resolve => {
            const timer = setTimeout(() => resolve(null), this.timeoutMs);
            this.versionWaiter = text => {
                clearTimeout(timer);
                resolve(text);
            };
        });
        this.send('VERSION');
        return reply;
    }

    /** Sends every read at once and gives their replies in the same order. Throws
     * NetcmdBurstTooBigError, before sending, when the replies wouldn't fit. */
    burst(ram: NetcmdRam, reads: readonly NetcmdRead[]): Promise<ReadReply[]> {
        const texts = reads.map(r => readCommandText(ram, r));
        const replyBytes = reads.reduce((sum, r) => sum + replyBytesOf(r), 0);
        if (replyBytes > this.burstReplyBytes) {
            throw new NetcmdBurstTooBigError(
                `${reads.length} reads would bring back ${replyBytes} bytes of replies, over ${this.burstReplyBytes}`,
            );
        }
        if (this.failure) return Promise.reject(this.failure);
        if (this.burstNow) return Promise.reject(new Error('one burst at a time'));
        if (reads.length === 0) return Promise.resolve([]);
        return new Promise<ReadReply[]>((resolve, reject) => {
            const timer = setTimeout(
                () =>
                    this.fail(
                        new NetcmdUnansweredError(
                            `RetroArch answered ${this.burstNow?.replies.length ?? 0} of ${reads.length} reads`,
                        ),
                    ),
                this.timeoutMs,
            );
            this.burstNow = {
                expected: reads.map(r => ({
                    header: `${ram.command} ${(ram.base + r.offset).toString(16)}`,
                    length: r.length,
                })),
                replies: [],
                resolve: replies => {
                    clearTimeout(timer);
                    resolve(replies);
                },
                reject: e => {
                    clearTimeout(timer);
                    reject(e);
                },
            };
            for (const text of texts) this.send(text);
        });
    }

    close(): void {
        if (this.closed) return;
        this.closed = true;
        this.fail(new NetcmdUnansweredError('the try was closed'));
        this.socket.close();
    }

    private send(text: string): void {
        assertAllowedCommand(text);
        this.socket.send(text, this.port, LOOPBACK, e => {
            if (e) this.fail(new NetcmdUnansweredError(e.message));
        });
    }

    private onMessage(message: Buffer, from: dgram.RemoteInfo): void {
        /* NETCMD-04: only RetroArch's own port on this machine speaks for it */
        if (from.address !== LOOPBACK || from.port !== this.port) {
            log('dropped a datagram from another port');
            return;
        }
        const text = ReplyText.safeParse(message.toString('latin1'));
        if (!text.success) return this.fail(new NetcmdReplyError('a reply too long'));
        if (VERSION_REPLY.test(text.data)) {
            this.versionWaiter?.(text.data.trimEnd());
            this.versionWaiter = null;
            return;
        }
        const burst = this.burstNow;
        const parsed = parseReadReply(text.data);
        if (!parsed) return this.fail(new NetcmdReplyError("a reply that isn't a read's"));
        if (!burst) return;
        const expected = burst.expected[burst.replies.length];
        if (!expected) return this.fail(new NetcmdReplyError('a reply nothing asked for'));
        /* a reply out of place: one before it was lost */
        if (parsed.header !== expected.header) {
            return this.fail(new NetcmdUnansweredError(`a reply to ${expected.header} was lost`));
        }
        if (parsed.reply.kind === 'bytes' && parsed.reply.bytes.length !== expected.length) {
            return this.fail(
                new NetcmdReplyError(
                    `RetroArch answered ${parsed.reply.bytes.length} bytes of ${expected.length} at ${expected.header}`,
                ),
            );
        }
        burst.replies.push(parsed.reply);
        if (burst.replies.length === burst.expected.length) {
            this.burstNow = null;
            burst.resolve(burst.replies);
        }
    }

    private fail(e: Error): void {
        this.failure ??= e;
        const burst = this.burstNow;
        this.burstNow = null;
        burst?.reject(this.failure);
    }
}
