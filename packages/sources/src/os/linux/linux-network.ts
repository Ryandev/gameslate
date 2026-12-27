import type { OsNetwork, PortExposure } from '../os.js';
import { linuxProcesses } from './linux-processes.js';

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

/** Linux's own adapters a phone can't reach: loopback and the container bridges and tunnel. */
export function linuxIsLanAddress(adapter: string): boolean {
    return !(
        adapter === 'lo' ||
        adapter.startsWith('docker') ||
        adapter.startsWith('podman') ||
        adapter.startsWith('tailscale')
    );
}

export const linuxNetwork: OsNetwork = {
    isLanAddress: linuxIsLanAddress,
    pcOs: 'other',
    findsRunningGames: false,
    udpPortExposure: port =>
        new Promise(resolve => resolve(linuxPortExposure(linuxProcesses.udpSocketTables(), port))),
};
