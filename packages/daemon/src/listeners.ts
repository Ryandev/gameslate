import http from 'node:http';
import type net from 'node:net';

/*
 * The addresses GameSlate listens on (docs/specs/network-access.md). Off, only the loopback
 * addresses: nothing on the network can connect, so Windows' firewall has nothing to ask about.
 * On, every IPv4 address, as before the switch, and IPv6 loopback. One http.Server per address,
 * each fully set up (timeouts, upgrades), so switching closes one and opens another while the
 * readers and every loopback connection carry on.
 */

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

export class Listeners {
    private readonly servers = new Map<string, http.Server>();
    private readonly sockets = new Set<net.Socket>();
    private boundPort: number | null = null;

    /**
     * @param setup gives each new server its request and upgrade handlers
     * @param port the configured port; 0 asks the system for one (tests), then every address
     *   takes the port the first was given
     */
    constructor(
        private readonly setup: (server: http.Server) => void,
        private readonly port: number,
        private readonly log: (line: string) => void,
    ) {}

    /** The port listened on. Throws before the first listen. */
    get listeningPort(): number {
        if (this.boundPort === null) throw new Error('the daemon is not listening yet');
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
            server.close();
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
                    server.closeAllConnections();
                    server.close(() => resolve());
                }),
        );
        this.servers.clear();
        for (const socket of this.sockets) socket.destroy();
        await Promise.all(closing);
    }

    private async open(address: string): Promise<void> {
        const server = http.createServer();
        this.setup(server);
        server.on('connection', socket => {
            this.sockets.add(socket);
            socket.on('close', () => this.sockets.delete(socket));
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
            if (!isNoIpv6(address, e)) throw e;
            this.log(`[gameslate] no IPv6 loopback here (${String(e)}): listening on IPv4 only`);
            return;
        }
        const bound = server.address();
        if (bound === null || typeof bound === 'string')
            throw new Error(`no port for the server on ${address}`);
        this.boundPort = bound.port;
        /* a listening server's later error (rare) is logged, never an uncaught throw */
        server.on('error', e => this.log(`[gameslate] the server on ${address}: ${e.message}`));
        this.servers.set(address, server);
    }
}
