import type http from 'node:http';
import net from 'node:net';
import { guard } from '@gameslate/sdk';
import debug from 'debug';
import { makeHttpServer, SERVER_LIMITS, type ServerLimits } from './request-limits.js';

/*
 * The addresses GameSlate listens on (docs/specs/network-access.md). Off, only the loopback
 * addresses: nothing on the network can connect, so Windows' firewall has nothing to ask about.
 * On, every IPv4 address, as before the switch, and IPv6 loopback. One http.Server per address,
 * each fully set up (timeouts, upgrades), so switching closes one and opens another while the
 * readers and every loopback connection carry on.
 *
 * https shares the port (PAIRING-01): each connection's first byte tells a TLS handshake (0x16)
 * from http, and the connection goes to the https server or the address's http server.
 */

/** A TLS record's first byte when it carries a handshake: every TLS connection starts so. */
export const TLS_HANDSHAKE_BYTE = 0x16;
const trace = debug('gameslate:network');
const LOOPBACK_V4 = '127.0.0.1';
const LOOPBACK_V6 = '::1';
const ANY_V4 = '0.0.0.0';

/** The addresses to listen on for the switch's state. */
export function listenAddresses(lan: boolean): readonly string[] {
    return lan ? [ANY_V4, LOOPBACK_V6] : [LOOPBACK_V4, LOOPBACK_V6];
}

/** Whether a connection's remote address is this computer's loopback, by the socket itself
 * (never a header): 127.0.0.0/8, ::1, or either as an IPv4-mapped IPv6 address. */
export function isLoopbackAddress(address: string | undefined): boolean {
    if (address === undefined) return false;
    const a = address.toLowerCase();
    const v4 = a.startsWith('::ffff:') ? a.slice('::ffff:'.length) : a;
    return a === LOOPBACK_V6 || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4);
}

/* IPv6 switched off on this computer: IPv4 loopback still serves `localhost` */
const NO_IPV6 = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT']);

/** Whether a failed listen on `address` means only that this computer has no IPv6 (NETWORK-02):
 * then `::1` is skipped, said; any other failure, or on another address, stops the listen. */
export function isNoIpv6(address: string, e: unknown): boolean {
    const code = e instanceof Error && 'code' in e ? e.code : undefined;
    return address === LOOPBACK_V6 && typeof code === 'string' && NO_IPV6.has(code);
}

/** Hands a new connection to the server its first byte calls for: the https server for a TLS
 * handshake, else `plain`. A TLS connection with no https server (the switch off) is closed. A
 * connection that sends nothing in `firstByteTimeoutMs` is closed too: until its first byte it
 * belongs to no server, so no server's timeouts hold it (NETWORK-18). */
export function routeByFirstByte(
    socket: net.Socket,
    plain: net.Server,
    secure: () => net.Server | null,
    firstByteTimeoutMs = SERVER_LIMITS.firstByteTimeoutMs,
): void {
    /* a reset before the first byte would otherwise be an uncaught error */
    socket.on('error', () => socket.destroy());
    socket.setTimeout(firstByteTimeoutMs, () => socket.destroy());
    socket.once('data', (chunk: Buffer) => {
        socket.setTimeout(0);
        socket.pause();
        socket.unshift(chunk);
        if (chunk[0] !== TLS_HANDSHAKE_BYTE) {
            plain.emit('connection', socket);
            socket.resume();
            return;
        }
        const tlsServer = secure();
        if (tlsServer === null) return void socket.destroy();
        /* left paused: the TLS socket reads what is buffered itself, on the next tick, and a
         * resume here would let the handshake's first bytes flow past it */
        tlsServer.emit('connection', socket);
    });
}

/** Another program holds the port (LINUXINSTALL-38): the message is the whole line a player reads. */
export class PortTakenError extends Error {
    constructor(readonly port: number) {
        super(`Another program is using port ${port}.`);
        this.name = 'PortTakenError';
    }
}

interface Listening {
    front: net.Server;
    http: http.Server;
}

export class Listeners {
    private readonly servers = new Map<string, Listening>();
    private readonly sockets = new Set<net.Socket>();
    private boundPort: number | null = null;
    private readonly secure: () => net.Server | null;
    private readonly limits: ServerLimits;

    /**
     * @param setup gives each new server its request and upgrade handlers
     * @param port the configured port; 0 asks the system for one (tests), then every address
     *   takes the port the first was given
     * @param opts.secure the https server TLS connections go to, or null while there is none
     * @param opts.limits the slow-client limits (NETWORK-18): the daemon's own; a test's are shorter
     */
    constructor(
        private readonly setup: (server: http.Server) => void,
        private readonly port: number,
        private readonly log: (line: string) => void,
        opts: { secure?: () => net.Server | null; limits?: ServerLimits } = {},
    ) {
        this.secure = opts.secure ?? (() => null);
        this.limits = opts.limits ?? SERVER_LIMITS;
    }

    /** The port listened on. Throws before the first listen. */
    get listeningPort(): number {
        guard(this.boundPort !== null, 'the daemon is not listening yet');
        return this.boundPort;
    }

    /**
     * Listens on exactly `addresses`: closes the servers on any other address first (0.0.0.0
     * can't bind while 127.0.0.1 holds the port), then opens the new ones. Their connections
     * stay open; `closeOutsideLoopback` ends the network's.
     */
    async listenOn(addresses: readonly string[]): Promise<void> {
        for (const [address, server] of this.servers) {
            if (addresses.includes(address)) continue;
            server.front.close();
            server.http.close();
            this.servers.delete(address);
        }
        for (const address of addresses) {
            if (this.servers.has(address)) continue;
            await this.open(address);
        }
    }

    /** Ends every connection that didn't come from this computer. */
    closeOutsideLoopback(): void {
        for (const socket of this.sockets) {
            if (!isLoopbackAddress(socket.remoteAddress)) socket.destroy();
        }
    }

    /** Stops listening and ends every connection. */
    async close(): Promise<void> {
        const closing = [...this.servers.values()].map(
            server =>
                new Promise<void>(resolve => {
                    server.http.closeAllConnections();
                    server.http.close();
                    server.front.close(() => resolve());
                }),
        );
        this.servers.clear();
        for (const socket of this.sockets) socket.destroy();
        await Promise.all(closing);
    }

    private async open(address: string): Promise<void> {
        const plain = makeHttpServer(this.limits);
        this.setup(plain);
        const server = net.createServer(socket => {
            this.sockets.add(socket);
            socket.on('close', () => this.sockets.delete(socket));
            routeByFirstByte(socket, plain, this.secure, this.limits.firstByteTimeoutMs);
        });
        const port = this.boundPort ?? this.port;
        try {
            await new Promise<void>((resolve, reject) => {
                server.once('error', reject);
                server.listen(port, address, () => {
                    server.off('error', reject);
                    resolve();
                });
            });
        } catch (e) {
            /* `plain` was told it listens, so its slow-request check runs until it is closed */
            plain.close();
            if (e instanceof Error && 'code' in e && e.code === 'EADDRINUSE') {
                trace(`${address}:${port}: ${e.stack ?? e.message}`);
                throw new PortTakenError(port);
            }
            if (!isNoIpv6(address, e)) throw e;
            this.log(`[gameslate] no IPv6 loopback here (${String(e)}): listening on IPv4 only`);
            return;
        }
        const bound = server.address();
        guard(bound !== null && typeof bound !== 'string', `no port for the server on ${address}`);
        this.boundPort = bound.port;
        /* a listening server's later error (rare) is logged, never an uncaught throw */
        server.on('error', e => this.log(`[gameslate] the server on ${address}: ${e.message}`));
        this.servers.set(address, { front: server, http: plain });
    }
}
