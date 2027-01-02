/*
 * Safari's engine for the demo. Here, Playwright's WebKit. In a remote demo on the gaming PC
 * (docs/remote-check.md), the laptop's: its WebKit won't start on the PC (no EGL driver for its
 * software rendering, 2026-12-23), so the laptop serves one, and its ssh forwards a socket into
 * the run's sandbox. Playwright connects over TCP, so a loopback relay inside the sandbox joins
 * the two, and the browser reaches the demo's daemon on the sandbox's loopback through the
 * connection (`exposeNetwork`), never the laptop's network.
 */
import net from 'node:net';
import { OWN_SIGNALS } from './stop-on-signals.mjs';

export const WEBKIT_SOCKET_ENV = 'MABEL_DEMO_WEBKIT_SOCKET';
export const WEBKIT_PATH_ENV = 'MABEL_DEMO_WEBKIT_PATH';

/** `engine` with `launch` given none of Playwright's own signal handlers (DEMO-91): with them, Ctrl-C ends the tool
 * before its own handler has stopped the daemon and removed its folder. */
export const withoutOwnSignals = engine => ({
    launch: options => engine.launch({ ...options, ...OWN_SIGNALS }),
    connect: (...asked) => engine.connect(...asked),
});

/** A loopback port that carries each connection to unix socket `socketPath`; `{ port, close }`. */
export async function relayToSocket(socketPath) {
    const server = net.createServer(client => {
        const upstream = net.connect(socketPath);
        client.pipe(upstream);
        upstream.pipe(client);
        /* Recovered: either side closing ends both; Playwright reports the lost browser */
        client.on('error', () => upstream.destroy());
        upstream.on('error', () => client.destroy());
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (address === null || typeof address === 'string')
        throw new Error('the WebKit relay has no TCP port');
    return { port: address.port, close: () => server.close() };
}

/**
 * WebKit for the demo: launched here, or, with both env variables set, the laptop's through the
 * forwarded socket. One set without the other is a broken remote run, and fails.
 */
export async function launchWebkit(webkit, env = process.env) {
    const socketPath = env[WEBKIT_SOCKET_ENV];
    const wsPath = env[WEBKIT_PATH_ENV];
    if (socketPath === undefined && wsPath === undefined)
        return webkit.launch().catch(err => {
            throw new Error(
                `WebKit won't start (run: yarn playwright install webkit): ${err.message}`,
            );
        });
    if (!socketPath || !wsPath)
        throw new Error(`${WEBKIT_SOCKET_ENV} and ${WEBKIT_PATH_ENV} come together: one is unset`);
    const relay = await relayToSocket(socketPath);
    const browser = await webkit
        .connect(`ws://127.0.0.1:${relay.port}${wsPath}?browser=webkit`, {
            exposeNetwork: '<loopback>',
        })
        .catch(err => {
            relay.close();
            throw new Error(
                `the laptop's WebKit can't be reached through the run's socket: ${err.message}`,
            );
        });
    browser.on('disconnected', relay.close);
    return browser;
}
