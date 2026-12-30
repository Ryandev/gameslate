import { describe, expect, it } from 'vitest';
import {
    linuxDefaultRoutes,
    linuxIsLanAddress,
    linuxNetwork,
    linuxPortExposure,
} from './linux-network.js';

describe('Linux behind Os.network', () => {
    it('OSNET-01: leaves out loopback, bridges and tunnels, keeps the rest', () => {
        for (const name of [
            'lo',
            'docker0',
            'podman1',
            'tailscale0',
            'virbr0',
            'br-1a2b3c4d5e6f',
            'veth12ab',
            'vboxnet0',
            'wg0',
            'tun0',
            'tap0',
            'nordlynx',
            'proton0',
            'pvpnksintrf0',
            'wg-mullvad',
            'ztabcdefgh',
        ]) {
            expect(linuxIsLanAddress(name), name).toBe(false);
        }
        for (const name of ['wlan0', 'wlp4s0', 'eth0', 'enp3s0', 'eno1', 'br0', 'vEthernet (x)']) {
            expect(linuxIsLanAddress(name), name).toBe(true);
        }
        expect(linuxNetwork.isLanAddress('eth0', '169.254.1.1')).toBe(true);
    });

    it('OSNET-07: reads the adapters with a default route, the lowest metric first', () => {
        const table = [
            'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT',
            'wlan0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0',
            'tun0\t00000000\t00000000\t0001\t0\t0\t50\t00000080\t0\t0\t0',
            'dead0\t00000000\t00000000\t0201\t0\t0\t1\t00000000\t0\t0\t0',
            'down0\t00000000\t00000000\t0002\t0\t0\t2\t00000000\t0\t0\t0',
            'eth0\t00000000\t0101A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0',
            /* a tunnel under an ordinary name: into it, to no router */
            'home\t00000000\t00000000\t0001\t0\t0\t5\t00000000\t0\t0\t0',
            'eth0\t0001A8C0\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0',
            '',
        ].join('\n');
        expect(linuxDefaultRoutes(table)).toEqual([
            { by: 'adapter', name: 'eth0' },
            { by: 'adapter', name: 'wlan0' },
        ]);
        expect(linuxDefaultRoutes('Iface\n')).toEqual([]);
    });

    it.runIf(process.platform === 'linux')('OSNET-07: reads this machine’s own table', async () => {
        const routes = await linuxNetwork.defaultRoutes();
        expect(routes.every(r => r.by === 'adapter' && r.name !== '')).toBe(true);
    });

    it('OSNET-02: the PC is not a Windows one', () => {
        expect(linuxNetwork.pcOs).toBe('other');
    });

    it('OSNET-06: a game is launched through GameSlate here, never found running', () => {
        expect(linuxNetwork.findsRunningGames).toBe(false);
    });

    it('OSNET-03: reads /proc/net/udp: every interface, loopback only, or not bound', () => {
        const table = (local: string) =>
            `  sl  local_address rem_address   st\n   1: ${local} 00000000:0000 07\n`;
        expect(linuxPortExposure([table('00000000:D83B')], 55355)).toBe('network');
        expect(linuxPortExposure([table('0100007F:D83B')], 55355)).toBe('loopback');
        expect(linuxPortExposure([table('0100007F:D83C')], 55355)).toBe('unbound');
        expect(
            linuxPortExposure(
                [table('0100007F:D83B'), table('00000000000000000000000000000000:D83B')],
                55355,
            ),
        ).toBe('network');
    });
});
