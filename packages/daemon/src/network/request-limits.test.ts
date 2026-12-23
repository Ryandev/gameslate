import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { Listeners } from './listeners.js';
import {
    makeHttpServer,
    makeHttpsServer,
    SERVER_LIMITS,
    type ServerLimits,
} from './request-limits.js';

/* Short limits so a test needn't wait the real 15 s; the real ones are pinned below. */
const QUICK: ServerLimits = {
    headersTimeout: 100,
    requestTimeout: 200,
    connectionsCheckingInterval: 50,
    handshakeTimeout: 100,
    firstByteTimeoutMs: 100,
};

/* A server that never cuts a slow socket would leave these waiting: they fail on this, not on the
 * suite's 30 s. Room for a loaded machine, not a budget. */
const ROOM_MS = 10_000;

/** Resolves when the server cuts the socket; rejects when it hasn't within the room. */
export function cutOff(socket: net.Socket): Promise<void> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.destroy();
            reject(new Error(`the server had not closed the socket in ${ROOM_MS} ms`));
        }, ROOM_MS);
        socket.on('close', () => {
            clearTimeout(timer);
            resolve();
        });
        socket.on('error', () => undefined);
        /* the server's 408 must be read, or the socket never sees the end */
        socket.resume();
    });
}

const open: Listeners[] = [];
afterEach(async () => {
    for (const listeners of open.splice(0)) await listeners.close();
});

async function listening(limits: ServerLimits = QUICK): Promise<number> {
    const listeners = new Listeners(
        server => server.on('request', (_req, res) => res.end('served')),
        0,
        () => undefined,
        { limits },
    );
    open.push(listeners);
    await listeners.listenOn(['127.0.0.1']);
    return listeners.listeningPort;
}

describe('the slow-client limits', () => {
    it('NETWORK-18: are 15 s for a first byte, a handshake and headers, 60 s for a request', () => {
        expect(SERVER_LIMITS.firstByteTimeoutMs).toBe(15_000);
        expect(SERVER_LIMITS.handshakeTimeout).toBe(15_000);
        expect(SERVER_LIMITS.headersTimeout).toBe(15_000);
        expect(SERVER_LIMITS.requestTimeout).toBe(60_000);
        /* checked often enough that a 15 s limit isn't held for 30 s (Node's default check) */
        expect(SERVER_LIMITS.connectionsCheckingInterval).toBeLessThanOrEqual(5_000);
    });

    it('NETWORK-18: the servers are made with them', () => {
        for (const server of [makeHttpServer(), makeHttpsServer({})]) {
            expect(server.headersTimeout).toBe(SERVER_LIMITS.headersTimeout);
            expect(server.requestTimeout).toBe(SERVER_LIMITS.requestTimeout);
        }
    });

    it('NETWORK-18: a request sent whole is served (the limits cut slow ones only)', async () => {
        const port = await listening();
        const socket = net.connect(port, '127.0.0.1');
        const answer = new Promise<string>(resolve => {
            let text = '';
            socket.on('data', chunk => (text += chunk.toString('utf8')));
            socket.on('end', () => resolve(text));
        });
        socket.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
        expect(await answer).toContain('served');
    });
});

describe("the daemon's listeners cut a slow connection (NETWORK-18)", () => {
    it('NETWORK-18: one that never sends a byte', async () => {
        const port = await listening();
        await cutOff(net.connect(port, '127.0.0.1'));
    });

    it('NETWORK-18: one that never finishes its request headers', async () => {
        const port = await listening();
        const socket = net.connect(port, '127.0.0.1');
        socket.write('GET / HTTP/1.1\r\nHost: x\r\n');
        await cutOff(socket);
    });

    it('NETWORK-18: one that never finishes its body, once the request time is up', async () => {
        const port = await listening();
        const socket = net.connect(port, '127.0.0.1');
        socket.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nab');
        await cutOff(socket);
    });
});
