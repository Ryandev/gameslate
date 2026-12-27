import { afterEach, describe, expect, it } from 'vitest';
import {
    WINDOWS_NETSTAT_TABLES,
    windowsIsLanAddress,
    windowsNetstatPath,
    windowsNetwork,
    windowsPortExposure,
} from './windows-network.js';

describe('Windows behind Os.network', () => {
    const saved = process.env.SystemRoot;
    afterEach(() => {
        if (saved === undefined) delete process.env.SystemRoot;
        else process.env.SystemRoot = saved;
    });

    it('OSNET-01: leaves out virtual, VPN and link-local adapters, keeps Wi-Fi and Ethernet', () => {
        for (const name of ['vEthernet (WSL)', 'NordLynx', 'Loopback Pseudo-Interface 1', 'lo']) {
            expect(windowsIsLanAddress(name, '10.0.0.2'), name).toBe(false);
        }
        expect(windowsIsLanAddress('Ethernet 3', '169.254.10.2')).toBe(false);
        expect(windowsIsLanAddress('Wi-Fi', '192.168.1.23')).toBe(true);
        expect(windowsIsLanAddress('Ethernet', '10.0.0.5')).toBe(true);
    });

    it('OSNET-02: the PC is a Windows one', () => {
        expect(windowsNetwork.pcOs).toBe('windows');
    });

    it('OSNET-06: a game is found running here, not launched through GameSlate', () => {
        expect(windowsNetwork.findsRunningGames).toBe(true);
    });

    it("OSNET-03: reads Windows' netstat the same way", () => {
        const netstat = (local: string) =>
            `\r\nActive Connections\r\n\r\n  Proto  Local Address  Foreign Address  State  PID\r\n  UDP    ${local}  *:*  4321\r\n`;
        expect(windowsPortExposure(netstat('0.0.0.0:55355'), 55355)).toBe('network');
        expect(windowsPortExposure(netstat('127.0.0.1:55355'), 55355)).toBe('loopback');
        expect(windowsPortExposure(netstat('0.0.0.0:55356'), 55355)).toBe('unbound');
        expect(windowsPortExposure(netstat('[::]:55355'), 55355)).toBe('network');
    });

    it("OSNET-03: runs Windows' own netstat by its full path, for IPv4 and IPv6 both", () => {
        /* a bare name is looked for in the working folder (the unpacked zip) before System32 */
        expect(windowsNetstatPath({ SystemRoot: 'C:\\WINDOWS' })).toBe(
            'C:\\WINDOWS\\System32\\netstat.exe',
        );
        expect(() => windowsNetstatPath({})).toThrow('SystemRoot is not set');
        expect(WINDOWS_NETSTAT_TABLES).toEqual(['UDP', 'UDPv6']);
    });

    it('OSNET-04: a port it cannot look up is an error, never "not bound"', async () => {
        delete process.env.SystemRoot;
        await expect(windowsNetwork.udpPortExposure(55355)).rejects.toThrow('SystemRoot');
    });
});
