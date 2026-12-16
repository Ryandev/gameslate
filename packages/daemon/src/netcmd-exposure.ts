import { execFile } from 'node:child_process';
import fs from 'node:fs';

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

/** Where the port is bound on this machine now. */
export async function portExposure(port: number): Promise<PortExposure> {
    if (process.platform === 'win32') {
        const text = await new Promise<string>((resolve, reject) =>
            execFile('netstat', ['-ano', '-p', 'UDP'], { windowsHide: true }, (e, out) =>
                e ? reject(new Error(e.message)) : resolve(out),
            ),
        );
        return windowsPortExposure(text, port);
    }
    const tables = ['/proc/net/udp', '/proc/net/udp6'].flatMap(file =>
        fs.existsSync(file) ? [fs.readFileSync(file, 'utf8')] : [],
    );
    return linuxPortExposure(tables, port);
}

/** What the player is told when the port is open to the network. */
export function exposedPortWarning(port: number): string {
    return `RetroArch's command port (UDP ${port}) listens on your network: unless a firewall blocks inbound UDP ${port}, anyone on it can read and change the game and run programs on this PC through RetroArch. Block it, or set network_cmd_bind_address = "127.0.0.1" on a RetroArch that has it.`;
}
