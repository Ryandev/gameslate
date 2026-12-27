import { execFile } from 'node:child_process';
import path from 'node:path';
import type { OsNetwork, PortExposure } from '../os.js';
import { guard } from '@gameslate/sdk';

/* Windows names its virtual and tunnel adapters, which a phone on the Wi-Fi can't reach: Hyper-V
 * and WSL (vEthernet), VirtualBox, VMware, VPNs */
const WINDOWS_VIRTUAL =
    /^(vEthernet|VirtualBox|VMware|Hyper-V|Tailscale|ZeroTier|WireGuard|NordLynx|OpenVPN|Loopback|Bluetooth)/i;

/** A real adapter's address, not a virtual or VPN adapter's nor a link-local 169.254 one
 * (WINDOWS-13). The name tests are Windows' own plus the Linux-named ones, which Windows may
 * also have through a container tool. */
export function windowsIsLanAddress(adapter: string, address: string): boolean {
    return !(
        adapter === 'lo' ||
        adapter.startsWith('docker') ||
        adapter.startsWith('podman') ||
        adapter.startsWith('tailscale') ||
        WINDOWS_VIRTUAL.test(adapter) ||
        address.startsWith('169.254.')
    );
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
    guard(root, 'SystemRoot is not set, so netstat.exe could not be found');
    return path.win32.join(root, 'System32', 'netstat.exe');
}

/* `-p UDP` lists IPv4 sockets only: IPv6 ones are asked for by name */
export const WINDOWS_NETSTAT_TABLES = ['UDP', 'UDPv6'] as const;

export const windowsNetwork: OsNetwork = {
    isLanAddress: windowsIsLanAddress,
    pcOs: 'windows',
    findsRunningGames: true,
    udpPortExposure: async port => {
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
    },
};
