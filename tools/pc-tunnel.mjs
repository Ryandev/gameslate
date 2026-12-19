/*
 * An SSH tunnel from this machine to the gaming PC's own loopback, for the live checks
 * (`ui-check.mjs`, `pc.mjs`). Since PAIRING-03 the PC's plain http address on the network serves
 * only the landing page, and refuses its WebSocket; through the tunnel the daemon sees a loopback
 * connection, so the check opens the app as the PC's own page (PAIRING-16, docs/specs/pairing.md).
 *
 * The tool starts `ssh -L` itself and stops it by the child it started, never by pattern
 * (unattended-work.md). The local end listens on 127.0.0.1 only: an address, so `localhost`
 * resolving to ::1 first (Node's ws) can't miss it, and the daemon answers to it as to
 * `localhost` (host-allowlist.ts).
 *
 * While it is open, anything on this machine that can reach 127.0.0.1:<port> is the PC to the
 * daemon (PAIRING-16): it lives only as long as the check. ssh runs `cat` on the PC on a stdin
 * pipe from us, so if the check dies by any means, even SIGKILL, the pipe closes and ssh ends.
 * And before the check opens the port, it proves the listener is ssh's, not a local process's
 * that took the free port first (it would be handed the page and its AI key).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { performance } from 'node:perf_hooks';

export const TUNNEL_HOST = '127.0.0.1';
/* ssh's login and the forward's first answer, on a Wi-Fi PC that may be waking */
export const TUNNEL_READY_MS = 20_000;
export const PROBE_EVERY_MS = 250;

/** ssh's arguments for a tunnel from `localPort` here to the PC's own `remotePort`. */
export function tunnelArgs(target, localPort, remotePort) {
    return [
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=6',
        /* a port it can't listen on fails ssh, rather than leave a tunnel that isn't there */
        '-o',
        'ExitOnForwardFailure=yes',
        '-L',
        `${TUNNEL_HOST}:${localPort}:127.0.0.1:${remotePort}`,
        target,
        /* ends when our end of its stdin closes: the tunnel can't outlive the check */
        'cat > /dev/null',
    ];
}

/** The page and WebSocket addresses the checks open through a tunnel on `localPort`. */
export function tunnelUrls(localPort) {
    const origin = `${TUNNEL_HOST}:${localPort}`;
    return { pageUrl: `http://${origin}/`, wsUrl: `ws://${origin}/ws` };
}

/** A port nothing listens on now, from the system. */
export function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, TUNNEL_HOST, () => {
            const { port } = server.address();
            server.close(() => resolve(port));
        });
    });
}

/** The inode of the socket listening on 127.0.0.1:`port`, from /proc/net/tcp's text. */
export function listenerInode(tcpTable, port) {
    const local = `0100007F:${port.toString(16).toUpperCase().padStart(4, '0')}`;
    for (const line of tcpTable.split('\n').slice(1)) {
        const f = line.trim().split(/\s+/);
        /* st 0A is LISTEN; the inode is the 10th field */
        if (f[1] === local && f[3] === '0A') return f[9];
    }
    return undefined;
}

/**
 * Whether `pid` holds the socket listening on 127.0.0.1:`port` (Linux: /proc). Throws where there
 * is no /proc to tell: the check can't then prove whose port it would open.
 */
export function listensOn(pid, port) {
    if (process.platform !== 'linux')
        throw new Error("pc-tunnel: can't prove the tunnel's port is ssh's without Linux's /proc");
    const inode = listenerInode(fs.readFileSync('/proc/net/tcp', 'utf8'), port);
    if (inode === undefined) return false;
    const fdDir = `/proc/${pid}/fd`;
    return fs.readdirSync(fdDir).some(fd => {
        try {
            return fs.readlinkSync(`${fdDir}/${fd}`) === `socket:[${inode}]`;
        } catch {
            /* an fd closed between the listing and the read is not the listener */
            return false;
        }
    });
}

/**
 * Whether the daemon answers through the tunnel, at its health route: null when it does, else
 * what came back instead (asked again until the time runs out, then said).
 */
export async function daemonAnswers(pageUrl) {
    try {
        const res = await fetch(new URL('/healthz', pageUrl), {
            signal: globalThis.AbortSignal.timeout(2000),
        });
        return res.ok ? null : `/healthz answered ${res.status}`;
    } catch (e) {
        return `/healthz: ${e.cause?.code ?? e.message}`;
    }
}

const defaultDeps = {
    spawn,
    freePort,
    probe: daemonAnswers,
    listensOn,
    now: () => performance.now(),
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    host: process,
};

/* a check killed by these fires no 'exit' event: the tunnel stops first, then the signal goes on */
const ENDING_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * Starts the tunnel and resolves once ssh holds the local port and the daemon answers through
 * it. Throws, with ssh's own words, when ssh ends first, or with the last thing seen when that
 * doesn't happen in `TUNNEL_READY_MS` (then the ssh it started is stopped). `close()` stops that
 * ssh, and only it.
 */
export async function openPcTunnel({ target, remotePort }, deps = defaultDeps) {
    const localPort = await deps.freePort();
    const child = deps.spawn('ssh', tunnelArgs(target, localPort, remotePort), {
        stdio: ['pipe', 'ignore', 'pipe'],
    });
    /* the tunnel never keeps the check's process alive: its 'exit' handler stops it (ui-check) */
    child.unref();
    child.stdin.unref();
    child.stderr.unref();
    let stderr = '';
    let ended = null;
    child.stderr.on('data', d => (stderr += d));
    child.on('exit', (code, signal) => (ended = signal ?? `exit ${code}`));
    child.on('error', e => (ended = e.message));
    const onSignal = sig => {
        close();
        deps.host.kill(deps.host.pid, sig);
    };
    const close = () => {
        for (const sig of ENDING_SIGNALS) deps.host.off(sig, onSignal);
        if (ended === null) child.kill('SIGTERM');
    };
    /* once: the handler is gone when the signal is raised again, so it ends the process */
    for (const sig of ENDING_SIGNALS) deps.host.once(sig, onSignal);
    const urls = tunnelUrls(localPort);
    const start = deps.now();
    for (;;) {
        if (ended !== null)
            throw new Error(
                `ssh -L to ${target} ended (${ended}): ${stderr.trim() || 'no message'}`,
            );
        const seen = deps.listensOn(child.pid, localPort)
            ? await deps.probe(urls.pageUrl)
            : `ssh isn't listening on ${TUNNEL_HOST}:${localPort} (yet, or another process took it)`;
        if (seen === null) return { localPort, pid: child.pid, ...urls, close };
        if (deps.now() - start >= TUNNEL_READY_MS) {
            close();
            throw new Error(
                `the tunnel to ${target} wasn't ready in ${TUNNEL_READY_MS / 1000} s: ${seen}` +
                    (stderr.trim() ? `; ssh said: ${stderr.trim()}` : ''),
            );
        }
        await deps.sleep(PROBE_EVERY_MS);
    }
}
