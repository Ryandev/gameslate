import { describe, expect, it } from 'vitest';
import { linuxIsLanAddress, linuxNetwork, linuxPortExposure } from './linux-network.js';

describe('Linux behind Os.network', () => {
    it('OSNET-01: leaves out loopback and the container bridges and tunnel, keeps the rest', () => {
        for (const name of ['lo', 'docker0', 'podman1', 'tailscale0']) {
            expect(linuxIsLanAddress(name), name).toBe(false);
        }
        for (const name of ['wlan0', 'eth0', 'enp3s0', 'vEthernet (x)']) {
            expect(linuxIsLanAddress(name), name).toBe(true);
        }
        expect(linuxNetwork.isLanAddress('eth0', '169.254.1.1')).toBe(true);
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
