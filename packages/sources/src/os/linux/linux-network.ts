import { readFile } from 'node:fs/promises';
import type { DefaultRoute, OsNetwork, PortExposure } from '../os.js';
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

/* loopback, the bridges containers and virtual machines sit on, and tunnels. A `br0` stays: it is how
 * a PC's own Ethernet is bridged */
const LINUX_VIRTUAL =
    /^(lo$|docker|podman|cni|flannel|br-|veth|vnet|virbr|lxcbr|lxdbr|incusbr|vboxnet|vmnet|tailscale|zt|wg|tun|tap|ppp|nordlynx|nordtun|proton|pvpn|mullvad|surfshark|cloudflare|ham\d)/;

/** Whether a phone could reach this adapter: Linux's own that it can't are left out. */
export function linuxIsLanAddress(adapter: string): boolean {
    return !LINUX_VIRTUAL.test(adapter);
}

/* /proc/net/route's flags: the route is up, goes to a router (a tunnel's goes straight into the
 * tunnel, whatever its adapter is called), and doesn't refuse what it matches */
const RTF_UP = 0x1;
const RTF_GATEWAY = 0x2;
const RTF_REJECT = 0x200;
const ANYWHERE = '00000000';

/** From /proc/net/route's text: the adapters whose route is for every address, lowest metric first. */
export function linuxDefaultRoutes(table: string): DefaultRoute[] {
    return table
        .split('\n')
        .slice(1)
        .flatMap(line => {
            const [name, destination, , flags = '', , , metric, mask] = line.trim().split(/\s+/);
            const set = parseInt(flags, 16);
            const usable =
                (set & RTF_UP) !== 0 && (set & RTF_GATEWAY) !== 0 && (set & RTF_REJECT) === 0;
            return name && destination === ANYWHERE && mask === ANYWHERE && usable
                ? [{ name, metric: Number(metric) }]
                : [];
        })
        .sort((a, b) => a.metric - b.metric)
        .map(({ name }) => ({ by: 'adapter', name }));
}

export const linuxNetwork: OsNetwork = {
    isLanAddress: linuxIsLanAddress,
    defaultRoutes: async () => linuxDefaultRoutes(await readFile('/proc/net/route', 'utf8')),
    pcOs: 'other',
    findsRunningGames: false,
    udpPortExposure: port =>
        new Promise(resolve => resolve(linuxPortExposure(linuxProcesses.udpSocketTables(), port))),
};
