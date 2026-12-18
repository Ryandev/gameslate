import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/*
 * Whether RetroArch's command port is open to the network (NETCMD-18). RetroArch 1.22.2 binds it
 * to every interface with no authentication, so anyone on the Wi-Fi could run code through it
 * (docs/adversarial-review.md M11). GameSlate doesn't open it, but reads through it, so it says so.
 */

/** Where the port is bound: beyond this machine, to this machine only, or nowhere. */
export type PortExposure = 'network' | 'loopback' | 'unbound';

/* "0100007F:D83B" (Linux's little-endian hex IPv4) and its IPv6 form, for 127.0.0.1 / ::1 */
const LINUX_LOOPBACK = new Set(['0100007F', '00000000000000000000000001000000']);

/** From /proc/net/udp and udp6's text. */
export function linuxPortExposure(tables: readonly string[], port: number): PortExposure {
    const binds = tables.flatMap(table =>
        table
            .split('\n')
            .slice(1)
            .flatMap(line => {
                const local = line.trim().split(/\s+/)[1];
                const [address, hexPort] = local?.split(':') ?? [];
                return address && hexPort && parseInt(hexPort, 16) === port ? [address] : [];
            }),
    );
    if (binds.length === 0) return 'unbound';
    return binds.every(a => LINUX_LOOPBACK.has(a.toUpperCase())) ? 'loopback' : 'network';
}

/** From `netstat -ano -p UDP` (Windows), whose lines read "UDP 0.0.0.0:55355 *:* 1234". */
export function windowsPortExposure(netstat: string, port: number): PortExposure {
    const binds = netstat.split(/\r?\n/).flatMap(line => {
        const [proto, local] = line.trim().split(/\s+/);
        if (proto !== 'UDP' || !local) return [];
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

/* `-p UDP` lists IPv4 sockets only: IPv6 ones are asked for by name */
export const WINDOWS_NETSTAT_TABLES = ['UDP', 'UDPv6'] as const;

/** Where the port is bound on this machine now. */
export async function portExposure(port: number): Promise<PortExposure> {
    if (process.platform === 'win32') {
        const netstat = windowsNetstatPath(process.env);
        const tables = await Promise.all(
            WINDOWS_NETSTAT_TABLES.map(
                table =>
                    new Promise<string>((resolve, reject) =>
                        execFile(netstat, ['-ano', '-p', table], { windowsHide: true }, (e, out) =>
                            e ? reject(new Error(e.message)) : resolve(out),
                        ),
                    ),
            ),
        );
        return windowsPortExposure(tables.join('\n'), port);
    }
    /* a kernel without IPv6 has no udp6; one without its IPv4 table can't be read at all */
    if (!fs.existsSync('/proc/net/udp')) throw new Error('/proc/net/udp is not there');
    const tables = ['/proc/net/udp', '/proc/net/udp6'].flatMap(file =>
        fs.existsSync(file) ? [fs.readFileSync(file, 'utf8')] : [],
    );
    return linuxPortExposure(tables, port);
}

/** What the player is told when the port is open to the network. */
export function exposedPortWarning(port: number): string {
    return `RetroArch's command port (UDP ${port}) listens on your network: unless a firewall blocks inbound UDP ${port}, anyone on it can read and change the game and run programs on this PC through RetroArch. Block it, or set network_cmd_bind_address = "127.0.0.1" on a RetroArch that has it.`;
}
