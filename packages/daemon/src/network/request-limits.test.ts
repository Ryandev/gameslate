import http from 'node:http';
import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { HTTP_SERVER_LIMITS } from './request-limits.js';

/* a socket the server cut: waiting for its event, never for a fixed time (vitest's timeout is room) */
const ROOM_MS = 30_000;

function closed(socket: net.Socket): Promise<void> {
    return new Promise(resolve => {
        socket.on('close', () => resolve());
        socket.on('error', () => undefined);
        /* the server's 408 must be read, or the socket never sees the end */
        socket.resume();
    });
}

async function listen(server: http.Server): Promise<number> {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    return address.port;
}

describe('request limits', () => {
    it('NETWORK-18: the production limits are 15 s for headers, 60 s for a request', () => {
        expect(HTTP_SERVER_LIMITS.headersTimeout).toBe(15_000);
        expect(HTTP_SERVER_LIMITS.requestTimeout).toBe(60_000);
        expect(HTTP_SERVER_LIMITS.headersTimeout).toBeLessThanOrEqual(
            HTTP_SERVER_LIMITS.requestTimeout,
        );
        /* checked often enough that a 15 s limit isn't held for 30 s (Node's default check) */
        expect(HTTP_SERVER_LIMITS.connectionsCheckingInterval).toBeLessThanOrEqual(5_000);
    });

    it(
        'NETWORK-18: a socket that never finishes its headers is closed by the server',
        async () => {
            const server = http.createServer({
                ...HTTP_SERVER_LIMITS,
                headersTimeout: 100,
                requestTimeout: 200,
                connectionsCheckingInterval: 50,
            });
            const port = await listen(server);
            const socket = net.connect(port, '127.0.0.1');
            socket.write('GET / HTTP/1.1\r\nHost: x\r\n');
            await closed(socket);
            expect(socket.destroyed).toBe(true);
            server.close();
        },
        ROOM_MS,
    );

    it(
        'NETWORK-18: a body that never finishes is closed once the request time is up',
        async () => {
            const server = http.createServer({
                ...HTTP_SERVER_LIMITS,
                headersTimeout: 200,
                requestTimeout: 200,
                connectionsCheckingInterval: 50,
            });
            const port = await listen(server);
            const socket = net.connect(port, '127.0.0.1');
            socket.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nab');
            await closed(socket);
            expect(socket.destroyed).toBe(true);
            server.close();
        },
        ROOM_MS,
    );
});
