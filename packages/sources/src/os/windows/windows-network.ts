import { execFile } from 'node:child_process';
import path from 'node:path';
import type { DefaultRoute, OsNetwork, PortExposure } from '../os.js';
import { guard } from '@mabelguide/sdk';

/* Windows names its virtual and tunnel adapters, which a phone on the Wi-Fi can't reach: Hyper-V
 * and WSL (vEthernet), VirtualBox, VMware, VPNs */
const WINDOWS_VIRTUAL =
    /^(vEthernet|VirtualBox|VMware|Hyper-V|Tailscale|ZeroTier|WireGuard|NordLynx|OpenVPN|Loopback|Bluetooth|TAP-|Wintun|Proton|Mullvad|Cloudflare|Surfshark|ExpressVPN|CyberGhost|Windscribe|TunnelBear|IPVanish|Private Internet|Hamachi|Radmin|Fortinet|Cisco|(virbr|br-|vboxnet)|(wg|tun|tap)\d)/i;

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

/** From `netstat -r -n` (Windows): the addresses of the adapters whose route is for every address,
 * lowest metric first. Only the line's numbers are read, for the words are in Windows' language:
 * "0.0.0.0  0.0.0.0  192.168.1.1  192.168.1.23  25", the last two the adapter's own address and the
 * metric. Only a route to a router counts: a tunnel's has words where the router's address is ("On-link"),
 * whatever its adapter is called. */
export function windowsDefaultRoutes(netstat: string): DefaultRoute[] {
    return netstat
        .split(/\r?\n/)
        .flatMap(line => {
            const [, address, metric] =
                /^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+\d+\.\d+\.\d+\.\d+\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$/.exec(
                    line,
                ) ?? [];
            return address === undefined ? [] : [{ address, metric: Number(metric) }];
        })
        .sort((a, b) => a.metric - b.metric)
        .map(({ address }) => ({ by: 'address', address }));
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

/* a netstat that hangs must not hold up what waits for its answer */
const NETSTAT_TIMEOUT_MS = 10_000;

const runNetstat = (args: string[]) =>
    new Promise<string>((resolve, reject) =>
        execFile(
            windowsNetstatPath(process.env),
            args,
            { windowsHide: true, timeout: NETSTAT_TIMEOUT_MS },
            (e, out) => (e ? reject(new Error(e.message)) : resolve(out)),
        ),
    );

export const windowsNetwork: OsNetwork = {
    isLanAddress: windowsIsLanAddress,
    defaultRoutes: async () => windowsDefaultRoutes(await runNetstat(['-r', '-n'])),
    pcOs: 'windows',
    findsRunningGames: true,
    udpPortExposure: async port => {
        const tables = await Promise.all(
            WINDOWS_NETSTAT_TABLES.map(table => runNetstat(['-ano', '-p', table])),
        );
        return windowsPortExposure(tables.join('\n'), port);
    },
};
