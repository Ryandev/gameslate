import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { Listeners, PortTakenError, TLS_HANDSHAKE_BYTE, routeByFirstByte } from './listeners.js';

/*
 * One port for http and https (PAIRING-01): each connection's first byte picks its server. A
 * real socket pair on loopback; the servers are stand-ins that record the connection they get.
 */

type Got = { socket: net.Socket | null; first: Buffer | null };

const servers: net.Server[] = [];
const clients: net.Socket[] = [];
afterEach(() => {
    for (const c of clients.splice(0)) c.destroy();
    for (const s of servers.splice(0)) s.close();
});

/** A loopback server that routes each connection, and a client connected to it. */
async function connect(secure: net.Server | null, firstByteTimeoutMs?: number) {
    /* servers that never listen: they only take what they're handed, as the daemon's do */
    const plain = new net.Server();
    const got: { plain: Got; secure: Got } = {
        plain: { socket: null, first: null },
        secure: { socket: null, first: null },
    };
    /* a server reads at once, as http's does */
    plain.on('connection', (s: net.Socket) => {
        got.plain.socket = s;
        s.once('data', (c: Buffer) => (got.plain.first = c));
    });
    secure?.on('connection', (s: net.Socket) => (got.secure.socket = s));
    let accepted: net.Socket | null = null;
    const server = net.createServer(socket => {
        accepted = socket;
        routeByFirstByte(socket, plain, () => secure, firstByteTimeoutMs);
    });
    servers.push(server);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    const client = net.connect(port, '127.0.0.1');
    clients.push(client);
    await new Promise<void>(resolve => client.once('connect', resolve));
    const serverSide = async () => {
        while (accepted === null) await new Promise(r => setTimeout(r, 5));
        return accepted;
    };
    return { client, got, serverSide };
}

const until = async (check: () => boolean) => {
    while (!check()) await new Promise(r => setTimeout(r, 5));
};

const closedOn = (socket: net.Socket) =>
    new Promise<void>(resolve => {
        if (socket.destroyed) resolve();
        else socket.once('close', () => resolve());
    });

describe('routeByFirstByte', () => {
    it('PAIRING-01: a TLS handshake goes to the https server, its first bytes still to read', async () => {
        const { client, got } = await connect(new net.Server());
        client.write(Buffer.from([TLS_HANDSHAKE_BYTE, 3, 1]));
        await until(() => got.secure.socket !== null);
        expect(got.plain.socket).toBeNull();
        expect(got.secure.socket?.read()).toEqual(Buffer.from([TLS_HANDSHAKE_BYTE, 3, 1]));
    });

    it('PAIRING-01: anything else goes to the http server, its first bytes still to read', async () => {
        const { client, got } = await connect(new net.Server());
        client.write('GET / HTTP/1.1\r\n');
        await until(() => got.plain.first !== null);
        expect(got.plain.first?.toString()).toBe('GET / HTTP/1.1\r\n');
        expect(got.secure.socket).toBeNull();
    });

    it('PAIRING-01: a TLS handshake with no https server (the switch off) is closed', async () => {
        const { client, got } = await connect(null);
        client.write(Buffer.from([TLS_HANDSHAKE_BYTE, 3, 1]));
        await closedOn(client);
        expect(got.plain.socket).toBeNull();
    });

    it('PAIRING-01: an error before the first byte closes that socket and throws nothing', async () => {
        const { got, serverSide } = await connect(new net.Server());
        const socket = await serverSide();
        expect(() => socket.emit('error', new Error('ECONNRESET'))).not.toThrow();
        await closedOn(socket);
        expect(got.plain.socket).toBeNull();
    });

    it('PAIRING-01: a connection that sends nothing is closed after its first-byte time', async () => {
        /* the timeout is the one given; how late it fires on a loaded machine isn't the point */
        const { client, got } = await connect(new net.Server(), 50);
        await closedOn(client);
        expect(got.plain.socket).toBeNull();
        expect(got.secure.socket).toBeNull();
    });
});

describe('a port another program holds (LINUXINSTALL-38)', () => {
    it('LINUXINSTALL-38 (a): listening on it fails with one plain line naming the port', async () => {
        const holder = new net.Server();
        servers.push(holder);
        await new Promise<void>(resolve => holder.listen(0, '127.0.0.1', resolve));
        const address = holder.address();
        const port = typeof address === 'object' && address !== null ? address.port : 0;
        expect(port).toBeGreaterThan(0);

        const listeners = new Listeners(
            () => undefined,
            port,
            () => undefined,
        );
        const failure = await listeners.listenOn(['127.0.0.1']).then(
            () => null,
            (e: unknown) => e,
        );
        expect(failure).toBeInstanceOf(PortTakenError);
        expect(failure instanceof PortTakenError && failure.port).toBe(port);
        expect(failure instanceof Error && failure.message).toBe(
            `Another program is using port ${port}.`,
        );
    });
});
