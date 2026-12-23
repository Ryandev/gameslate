import http from 'node:http';
import https from 'node:https';

/*
 * What a slow client may cost the daemon (NETWORK-18). Node's defaults are 60 s for the headers,
 * 300 s for the whole request and 120 s for a TLS handshake, checked every 30 s, and a connection
 * that has sent nothing yet belongs to no server (listeners.ts): a device on the Wi-Fi could open
 * sockets, send a byte now and then, and hold them. Ours are written down, shorter, and checked
 * more often.
 *
 * Every http and https server the daemon makes comes from `makeHttpServer` and `makeHttpsServer`
 * here, and ESLint refuses the Node calls anywhere else (eslint.config.mjs, "the servers"), so a
 * new server can't be made without the limits.
 *
 * A request here is a small JSON body at most (`MAX_BODY_CHARS` in each route), so a minute for all
 * of it is generous even on a phone at the edge of the Wi-Fi. A response isn't covered: a large
 * local asset may take as long as it needs.
 */

/** How long a connection may take to show it is a request: send its first byte, finish its TLS
 * handshake, finish its request headers. */
const START_MS = 15_000;

export interface ServerLimits {
    /** From the connection opening to the end of the request's headers. */
    headersTimeout: number;
    /** From the connection opening to the end of the request (headers and body). */
    requestTimeout: number;
    /** How often Node looks for requests past those two. */
    connectionsCheckingInterval: number;
    /** A TLS handshake that doesn't finish in this long is closed (https only). */
    handshakeTimeout: number;
    /** A connection that sends no first byte in this long is closed (listeners.ts). */
    firstByteTimeoutMs: number;
}

export const SERVER_LIMITS: ServerLimits = {
    headersTimeout: START_MS,
    requestTimeout: 60_000,
    connectionsCheckingInterval: 5_000,
    handshakeTimeout: START_MS,
    firstByteTimeoutMs: START_MS,
};

/**
 * An http server with the limits. It never listens itself (the listeners' front server does), so
 * it is told it does: that starts its checks of slow requests, as listening would.
 */
export function makeHttpServer(limits: ServerLimits = SERVER_LIMITS): http.Server {
    const { headersTimeout, requestTimeout, connectionsCheckingInterval } = limits;
    const server = http.createServer({
        headersTimeout,
        requestTimeout,
        connectionsCheckingInterval,
    });
    server.emit('listening');
    return server;
}

/** An https server with the limits and the given TLS settings; told it listens, as above. */
export function makeHttpsServer(
    tlsOptions: https.ServerOptions,
    limits: ServerLimits = SERVER_LIMITS,
): https.Server {
    const { headersTimeout, requestTimeout, connectionsCheckingInterval, handshakeTimeout } =
        limits;
    const server = https.createServer({
        ...tlsOptions,
        headersTimeout,
        requestTimeout,
        connectionsCheckingInterval,
        handshakeTimeout,
    });
    server.emit('listening');
    return server;
}
