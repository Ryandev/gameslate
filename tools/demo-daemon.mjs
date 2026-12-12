import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* The demo daemon `yarn ui:demo` checks against (tools/demo-session.mjs), one game at a time. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** `GAMESLATE_DEMO_PORT`, or a port the system says is free. A fixed port made two runs at once
 * (a worktree beside the main tree) share a demo daemon and fail on each other's notes (2026-12-12). */
export async function demoPort() {
    if (process.env.GAMESLATE_DEMO_PORT) return Number(process.env.GAMESLATE_DEMO_PORT);
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port from the system');
    await new Promise(resolve => server.close(resolve));
    return address.port;
}

export async function startDemo(game, port) {
    const child = spawn(process.execPath, [path.join(ROOT, 'tools/demo-session.mjs'), game], {
        env: { ...process.env, GAMESLATE_PORT: String(port) },
        stdio: 'ignore',
    });
    /* 30 s: room for a loaded machine (the demo waits as long for its daemon) */
    for (let i = 0; i < 300; i++) {
        try {
            if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) return child;
        } catch {
            /* Not listening yet: keep polling. */
        }
        await new Promise(r => setTimeout(r, 100));
    }
    child.kill('SIGTERM');
    throw new Error(`demo for ${game} did not start`);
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
