import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/*
 * Whether an emulator's port GameSlate reads through is open to the network. RetroArch 1.22.2
 * binds its command port to every interface with no authentication, so anyone on the Wi-Fi could
 * run code through it (NETCMD-18, docs/adversarial-review.md M11); DuckStation binds its GDB
 * server to loopback in its own code, so this is defence in depth there (DUCK-11). GameSlate
 * doesn't open either, but reads through them, so it says so.
 */

/** Where the port is bound: beyond this machine, to this machine only, or nowhere. */
export type PortExposure = 'network' | 'loopback' | 'unbound';

/** The emulators the daemon reads through a port of theirs. */
export type EmulatorId = 'retroarch' | 'duckstation';

/** The port's protocol: RetroArch's commands are UDP, DuckStation's GDB server TCP. */
export type PortProtocol = 'udp' | 'tcp';

/* netstat's foreign address for a TCP socket with no peer: a listener */
const WINDOWS_NO_PEER = new Set(['0.0.0.0:0', '[::]:0']);

/* /proc/net/tcp's state column for a listening socket */
const LINUX_TCP_LISTEN = '0A';

/* "0100007F:D83B" (Linux's little-endian hex IPv4) and its IPv6 form, for 127.0.0.1 / ::1 */
const LINUX_LOOPBACK = new Set(['0100007F', '00000000000000000000000001000000']);

/** From /proc/net/udp and udp6's text, or tcp and tcp6's (listening sockets only). */
export function linuxPortExposure(
    tables: readonly string[],
    port: number,
    protocol: PortProtocol,
): PortExposure {
    const binds = tables.flatMap(table =>
        table
            .split('\n')
            .slice(1)
            .flatMap(line => {
                const [, local, , state] = line.trim().split(/\s+/);
                if (protocol === 'tcp' && state !== LINUX_TCP_LISTEN) return [];
                const [address, hexPort] = local?.split(':') ?? [];
                return address && hexPort && parseInt(hexPort, 16) === port ? [address] : [];
            }),
    );
    if (binds.length === 0) return 'unbound';
    return binds.every(a => LINUX_LOOPBACK.has(a.toUpperCase())) ? 'loopback' : 'network';
}

/** From `netstat -ano -p UDP` (Windows), whose lines read "UDP 0.0.0.0:55355 *:* 1234", or
 * `-p TCP`, "TCP 127.0.0.1:2345 0.0.0.0:0 LISTENING 1234" (listening sockets only). */
export function windowsPortExposure(
    netstat: string,
    port: number,
    protocol: PortProtocol,
): PortExposure {
    const binds = netstat.split(/\r?\n/).flatMap(line => {
        const [proto, local, foreign] = line.trim().split(/\s+/);
        if (proto !== protocol.toUpperCase() || !local) return [];
        /* a listener has no peer; its state word is in Windows' own language, so not read */
        if (protocol === 'tcp' && !WINDOWS_NO_PEER.has(foreign ?? '')) return [];
        const at = local.lastIndexOf(':');
        return Number(local.slice(at + 1)) === port ? [local.slice(0, at)] : [];
    });
    if (binds.length === 0) return 'unbound';
    return binds.every(a => a === '127.0.0.1' || a === '[::1]') ? 'loopback' : 'network';
}

/** Windows' own netstat, by its full path: a bare name would be looked for in the working
 * folder and PATH first. Throws when Windows doesn't say where it lives. */
export function windowsNetstatPath(env: NodeJS.ProcessEnv): string {
    const root = env.SystemRoot;
    if (!root) throw new Error('SystemRoot is not set, so netstat.exe could not be found');
    return path.win32.join(root, 'System32', 'netstat.exe');
}

/** Where the port is bound on this machine now. */
export async function portExposure(port: number, protocol: PortProtocol): Promise<PortExposure> {
    if (process.platform === 'win32') {
        const netstat = windowsNetstatPath(process.env);
        /* `-p TCP` lists IPv4 sockets only: IPv6 ones are asked for by name */
        const tables = await Promise.all(
            [protocol, `${protocol}v6`].map(
                p =>
                    new Promise<string>((resolve, reject) =>
                        execFile(
                            netstat,
                            ['-ano', '-p', p.toUpperCase()],
                            { windowsHide: true },
                            (e, out) => (e ? reject(new Error(e.message)) : resolve(out)),
                        ),
                    ),
            ),
        );
        return windowsPortExposure(tables.join('\n'), port, protocol);
    }
    const v4 = `/proc/net/${protocol}`;
    /* a kernel without IPv6 has no tcp6; one without its IPv4 table can't be read at all */
    if (!fs.existsSync(v4)) throw new Error(`${v4} isn't there to read`);
    const tables = [v4, `${v4}6`].flatMap(file =>
        fs.existsSync(file) ? [fs.readFileSync(file, 'utf8')] : [],
    );
    return linuxPortExposure(tables, port, protocol);
}

/** What the player is told when an emulator's port is open to the network. */
export function exposedPortWarning(emulator: EmulatorId, port: number): string {
    switch (emulator) {
        case 'duckstation':
            return `DuckStation's GDB server (TCP ${port}) listens on your network: anyone on it can read and change the game. Turn the GDB server off in DuckStation's settings, or block inbound TCP ${port}.`;
        case 'retroarch':
            return `RetroArch's command port (UDP ${port}) listens on your network: unless a firewall blocks inbound UDP ${port}, anyone on it can read and change the game and run programs on this PC through RetroArch. Block it, or set network_cmd_bind_address = "127.0.0.1" on a RetroArch that has it.`;
    }
}
