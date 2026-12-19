import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
    PROBE_EVERY_MS,
    TUNNEL_READY_MS,
    daemonAnswers,
    freePort,
    listenerInode,
    listensOn,
    openPcTunnel,
    tunnelArgs,
    tunnelUrls,
} from '../tools/pc-tunnel.mjs';
import type { TunnelDeps } from '../tools/pc-tunnel.mjs';

const TARGET = 'gamer@gaming-pc.local';

/**
 * A fake ssh and clock: `probes` answers each health probe in turn (false, a 503, once they run
 * out); `onProbe` runs before each, to end ssh as it would. `listening` says whether ssh holds
 * the local port at each look (always, unless given).
 */
function fakes(
    probes: boolean[],
    onProbe: (n: number, ssh: FakeSsh) => void = () => {},
    listening: (look: number) => boolean = () => true,
) {
    const looks: [number | undefined, number][] = [];
    const spawned: { cmd: string; args: string[] }[] = [];
    const stdios: unknown[] = [];
    const probed: string[] = [];
    let clock = 0;
    let ssh: FakeSsh | undefined;
    const host = new FakeHost();
    const deps: TunnelDeps = {
        host,
        spawn(cmd, args, options) {
            spawned.push({ cmd, args });
            stdios.push(options.stdio);
            ssh = new FakeSsh();
            /* the fake has only what openPcTunnel uses: events, stderr, pid and kill */
            return ssh as unknown as ChildProcess;
        },
        freePort: () => Promise.resolve(45123),
        probe: url => {
            probed.push(url);
            if (ssh) onProbe(probed.length, ssh);
            return Promise.resolve(
                (probes[probed.length - 1] ?? false) ? null : '/healthz answered 503',
            );
        },
        listensOn: (pid, port) => {
            looks.push([pid, port]);
            return listening(looks.length);
        },
        now: () => clock,
        sleep: ms => {
            clock += ms;
            return Promise.resolve();
        },
    };
    return { deps, host, spawned, stdios, probed, looks, ssh: () => ssh, clock: () => clock };
}

/* the check's own process: its signal handlers, and the signals it raises on itself */
class FakeHost extends EventEmitter {
    pid = 777;
    raised: [number, string][] = [];
    kill(pid: number, sig: string) {
        this.raised.push([pid, sig]);
        return true;
    }
}

class FakeSsh extends EventEmitter {
    pid = 4242;
    unrefs: string[] = [];
    stdin = { unref: () => void this.unrefs.push('stdin') };
    stderr = Object.assign(new EventEmitter(), { unref: () => void this.unrefs.push('stderr') });
    kills: string[] = [];
    unref() {
        this.unrefs.push('ssh');
    }
    kill(sig: string) {
        this.kills.push(sig);
        return true;
    }
}

describe('tunnelArgs', () => {
    it("forwards a loopback port here to the PC's own loopback, failing rather than half-open", () => {
        expect(tunnelArgs(TARGET, 45123, 4310)).toEqual([
            '-o',
            'BatchMode=yes',
            '-o',
            'ConnectTimeout=6',
            '-o',
            'ExitOnForwardFailure=yes',
            '-L',
            '127.0.0.1:45123:127.0.0.1:4310',
            TARGET,
            /* ends with our stdin pipe: the tunnel dies with the check, even by SIGKILL */
            'cat > /dev/null',
        ]);
    });

    it('gives the page and WebSocket addresses on that port', () => {
        expect(tunnelUrls(45123)).toEqual({
            pageUrl: 'http://127.0.0.1:45123/',
            wsUrl: 'ws://127.0.0.1:45123/ws',
        });
    });
});

describe('openPcTunnel', () => {
    it('starts ssh and resolves once the daemon answers through it', async () => {
        const f = fakes([false, false, true]);
        const tunnel = await openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps);
        expect(f.spawned).toEqual([{ cmd: 'ssh', args: tunnelArgs(TARGET, 45123, 4310) }]);
        /* its stdin is ours: when we end, it reads the end and goes */
        expect(f.stdios).toEqual([['pipe', 'ignore', 'pipe']]);
        expect(f.probed).toEqual(Array(3).fill('http://127.0.0.1:45123/'));
        expect(tunnel).toMatchObject({
            localPort: 45123,
            pid: 4242,
            wsUrl: 'ws://127.0.0.1:45123/ws',
        });
        expect(f.ssh()?.kills).toEqual([]);
        /* a check that ends well isn't held open by its tunnel */
        expect(f.ssh()?.unrefs).toEqual(['ssh', 'stdin', 'stderr']);
        expect(f.looks).toEqual(Array(3).fill([4242, 45123]));
    });

    it("never opens a port ssh doesn't hold, and says so when that lasts", async () => {
        /* another process took the free port before ssh could: it would answer /healthz */
        const f = fakes(
            [true],
            () => {},
            () => false,
        );
        await expect(openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps)).rejects.toThrow(
            "ssh isn't listening on 127.0.0.1:45123 (yet, or another process took it)",
        );
        expect(f.probed).toEqual([]);
        expect(f.ssh()?.kills).toEqual(['SIGTERM']);
    });

    it('waits for ssh to hold its port before asking the daemon', async () => {
        const f = fakes(
            [true],
            () => {},
            look => look >= 3,
        );
        await openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps);
        expect(f.looks).toHaveLength(3);
        expect(f.probed).toHaveLength(1);
    });

    it('close stops the ssh it started, once, and not after it has ended', async () => {
        const f = fakes([true]);
        const tunnel = await openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps);
        tunnel.close();
        expect(f.ssh()?.kills).toEqual(['SIGTERM']);
        f.ssh()?.emit('exit', null, 'SIGTERM');
        tunnel.close();
        expect(f.ssh()?.kills).toEqual(['SIGTERM']);
    });

    it('a signal that ends the check stops the tunnel first, then ends the check', async () => {
        const f = fakes([true]);
        await openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps);
        f.host.emit('SIGHUP', 'SIGHUP');
        expect(f.ssh()?.kills).toEqual(['SIGTERM']);
        expect(f.host.raised).toEqual([[777, 'SIGHUP']]);
        /* raised again with no handler of ours left, so it ends the process */
        expect(f.host.listenerCount('SIGHUP')).toBe(0);
    });

    it('a closed tunnel leaves no signal handler behind', async () => {
        const f = fakes([true]);
        const tunnel = await openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps);
        expect(f.host.listenerCount('SIGTERM')).toBe(1);
        tunnel.close();
        for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'])
            expect(f.host.listenerCount(sig)).toBe(0);
    });

    it("fails with ssh's own words when ssh ends first", async () => {
        const f = fakes([], (n, ssh) => {
            if (n !== 2) return;
            ssh.stderr.emit(
                'data',
                'ssh: connect to host gaming-pc.local port 22: No route to host\n',
            );
            ssh.emit('exit', 255, null);
        });
        await expect(openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps)).rejects.toThrow(
            `ssh -L to ${TARGET} ended (exit 255): ssh: connect to host gaming-pc.local port 22: No route to host`,
        );
        expect(f.probed).toHaveLength(2);
    });

    it("fails when ssh can't start", async () => {
        const f = fakes(
            [],
            (n, ssh) => n === 1 && ssh.emit('error', new Error('spawn ssh ENOENT')),
        );
        await expect(openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps)).rejects.toThrow(
            'ended (spawn ssh ENOENT)',
        );
    });

    it("stops its ssh and says so when the daemon doesn't answer in time", async () => {
        const f = fakes([]);
        await expect(openPcTunnel({ target: TARGET, remotePort: 4310 }, f.deps)).rejects.toThrow(
            `the tunnel to ${TARGET} wasn't ready in 20 s: /healthz answered 503`,
        );
        expect(f.clock()).toBe(TUNNEL_READY_MS);
        expect(f.probed).toHaveLength(TUNNEL_READY_MS / PROBE_EVERY_MS + 1);
        expect(f.ssh()?.kills).toEqual(['SIGTERM']);
    });
});

describe('the real helpers', () => {
    it('freePort gives a port a server can then take', async () => {
        const port = await freePort();
        const server = http.createServer();
        await new Promise<void>(r => server.listen(port, '127.0.0.1', r));
        expect((server.address() as AddressInfo).port).toBe(port);
        await new Promise(r => server.close(r));
    });

    it('daemonAnswers reads the health route, and a refused port as not yet', async () => {
        const paths: string[] = [];
        let status = 503;
        const server = http.createServer((req, res) => {
            paths.push(req.url ?? '');
            res.writeHead(status).end();
        });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const { port } = server.address() as AddressInfo;
        const url = `http://127.0.0.1:${port}/`;
        expect(await daemonAnswers(url)).toBe('/healthz answered 503');
        status = 200;
        expect(await daemonAnswers(url)).toBeNull();
        expect(paths).toEqual(['/healthz', '/healthz']);
        await new Promise(r => server.close(r));
        /* a port nothing listens on: the forward isn't up yet */
        const closed = `http://127.0.0.1:${await freePort()}/`;
        expect(await daemonAnswers(closed)).toBe('/healthz: ECONNREFUSED');
    });
});

describe('whose port it is', () => {
    const TABLE =
        '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n' +
        '   0: 0100007F:B043 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 111 1\n' +
        '   1: 00000000:B044 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 222 1\n' +
        '   2: 0100007F:B045 0100007F:1F90 01 00000000:00000000 00:00000000 00000000  1000        0 333 1\n';

    it("reads the loopback listener's inode, not another address's or a connection's", () => {
        expect(listenerInode(TABLE, 0xb043)).toBe('111');
        /* listening on every address, not 127.0.0.1 */
        expect(listenerInode(TABLE, 0xb044)).toBeUndefined();
        /* a connection from that port, not a listener */
        expect(listenerInode(TABLE, 0xb045)).toBeUndefined();
    });

    it('tells the process holding a listener from one that does not', async () => {
        if (process.platform !== 'linux') return;
        const server = http.createServer();
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const { port } = server.address() as AddressInfo;
        try {
            expect(listensOn(process.pid, port)).toBe(true);
            expect(listensOn(process.ppid, port)).toBe(false);
        } finally {
            await new Promise(r => server.close(r));
        }
        expect(listensOn(process.pid, port)).toBe(false);
    });
});
