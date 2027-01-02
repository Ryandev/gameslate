import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* The demo daemon `yarn ui:demo` checks against (tools/demo-session.mjs), one per part. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* a port the system says is free, held until `close` */
async function heldPort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port from the system');
    return { port: address.port, close: () => new Promise(resolve => server.close(resolve)) };
}

/** Gives a port each time it's asked, never one twice: from `MABEL_DEMO_PORT` up, or one the
 * system says is free now, so ask as the demo starts: a port asked for minutes before may be
 * another's by then. A fixed port made two runs at once (a worktree beside the main tree) share a
 * demo daemon and fail on each other's notes (2026-12-12). */
export function portPicker(env = process.env) {
    const first = Number(env.MABEL_DEMO_PORT);
    const given = new Set();
    return async () => {
        if (first) {
            const port = first + given.size;
            given.add(port);
            return port;
        }
        for (;;) {
            const { port, close } = await heldPort();
            await close();
            if (given.has(port)) continue;
            given.add(port);
            return port;
        }
    };
}

export const demoPort = () => portPicker()();

const SESSION = path.join(ROOT, 'tools/demo-session.mjs');
/* past the session's own limit for its daemon (DAEMON_START_LIMIT_MS), so it says why first */
const START_LIMIT_MS = 150_000;
/* what a failed start quotes of the session's error output, and how long it waits for the end of it:
 * a daemon that dies writes its reason and a stack, then the session writes its own error after it */
const LAST_LINES = 30;
const LAST_CHARS = 6000;
const LAST_WORDS_MS = 2000;

/** Reads a session's error output as long as it runs, so its pipe never fills, and keeps the end of it. */
function lastWords(stream) {
    let kept = '';
    stream.setEncoding('utf8');
    stream.on('data', text => {
        kept = (kept + text).slice(-LAST_CHARS);
    });
    const ended = new Promise(resolve => stream.once('close', resolve));
    return async () => {
        /* its daemon shares the pipe and may outlive it for a moment */
        let limit;
        await Promise.race([ended, new Promise(r => (limit = setTimeout(r, LAST_WORDS_MS)))]);
        clearTimeout(limit);
        const lines = kept.split('\n').filter(line => line.trim() !== '');
        return lines
            .slice(-LAST_LINES)
            .map(line => `\n    ${line}`)
            .join('');
    };
}

/** The demo of `game` on `port`, once the session says its own daemon is up: whoever else answers
 * on that port is never taken for it, and a session that ends first is a failure at once, with the
 * last it wrote to its error output. */
export async function startDemo(game, port, session = SESSION, { onSpawn } = {}) {
    const child = spawn(process.execPath, [session, game], {
        env: { ...process.env, MABEL_PORT: String(port) },
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    /* `onSpawn(stop, force)` the moment the session is spawned: `stop` ends it as `stopDemo` does (the session stops its
     * daemon and removes its home on SIGTERM, DEMO-87), `force` kills it by its handle (DEMO-89, DEMO-90) */
    onSpawn?.(
        () => stopDemo(child, port),
        () => void child.kill('SIGKILL'),
    );
    const said = lastWords(child.stderr);
    let limit;
    try {
        await new Promise((resolve, reject) => {
            const fail = why => reject(new Error(`demo for ${game} did not start: ${why}`));
            limit = setTimeout(() => fail(`not up in ${START_LIMIT_MS / 1000} s`), START_LIMIT_MS);
            child.once('message', resolve);
            child.once('error', err => fail(err.message));
            child.once('exit', (code, signal) => fail(`it ended with ${code ?? signal}`));
        });
    } catch (err) {
        child.kill('SIGTERM');
        throw new Error(`${err.message}${await said()}`, { cause: err });
    } finally {
        clearTimeout(limit);
        if (child.connected) child.disconnect();
    }
    /* still read, but a daemon slow to end after stopDemo doesn't keep the caller running */
    child.stderr.unref();
    return child;
}

export async function stopDemo(child, port) {
    /* a demo that already exited (it crashed during the check) sends no further 'exit' */
    if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        await new Promise(r => child.once('exit', r));
    }
    // The demo's daemon child shuts down asynchronously; wait until the port is free.
    for (let i = 0; i < 50; i++) {
        try {
            await fetch(`http://127.0.0.1:${port}/healthz`);
        } catch {
            return;
        }
        await new Promise(r => setTimeout(r, 100));
    }
}
