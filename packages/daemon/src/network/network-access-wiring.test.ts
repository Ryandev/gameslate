import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { currentOs, osFor, startGivenOs } from '@gameslate/sources';
import { WINDOWS_PROGRAMS, type WindowsProgram } from '../attach/windows-programs.js';
import { daemonHttps, daemonNetwork } from './network-access.js';

/* the shipped list is empty until a reviewer adds an entry (windows-programs.ts), so a test of the
 * default needs one in it: the module's own constant, one entry long */
vi.mock('../attach/windows-programs.js', async importOriginal => {
    const actual: object = await importOriginal();
    return { ...actual, WINDOWS_PROGRAMS: [{ exeName: 'game.exe' }] };
});

/* SHELL-58 over the real parts: the switch `daemonNetwork` builds for the daemon reads the core's
 * list of Windows games it is given; a switch wired to a constant fails here. */

/* any host: the switch asks the OS what the PC is, which a Mac has no answer for */
beforeAll(() => void startGivenOs(osFor('linux')));

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/* only how many entries the list has matters to the switch: n of the core's own */
const listed = (n: number): readonly WindowsProgram[] => WINDOWS_PROGRAMS.slice(0, n);

/* `programs` left out is the daemon's own wiring: server.ts gives none */
function networkWith(programs?: readonly WindowsProgram[]) {
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-net-wiring-'));
    dirs.push(configDir);
    return daemonNetwork(
        {
            port: 0,
            configDir,
            network: { saved: false, fixed: false },
            startMdns: () => () => undefined,
            pcNames: () => Promise.resolve({ httpsName: 'pc.local', ip: '192.168.1.20' }),
        },
        { serve: () => undefined, mdnsFqdn: 'pc.local' },
        ...(programs ? [programs] : []),
    );
}

describe('SHELL-58: the daemon’s switch says whether the core lists Windows games', () => {
    it.each([
        [0, false],
        [1, true],
    ])('a list of %i entries gives windowsGames: %s', (n, windowsGames) => {
        expect(networkWith(listed(n)).viewForPc().windowsGames).toBe(windowsGames);
    });

    it('the daemon, which gives the switch no list, is wired to the core’s own: the default is that list, not an empty one', () => {
        expect(WINDOWS_PROGRAMS.length).toBeGreaterThan(0);
        expect(networkWith().viewForPc().windowsGames).toBe(true);
    });
});

describe('OSNET-07: the address the QR code and the certificate give', () => {
    it('OSNET-07: is the one the daemon’s own names read by the routes, at the start and at each check', async () => {
        const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-net-wiring-'));
        dirs.push(configDir);
        const adapter = (address: string): os.NetworkInterfaceInfo => ({
            address,
            family: 'IPv4',
            internal: false,
            netmask: '255.255.255.0',
            mac: '00:00:00:00:00:00',
            cidr: `${address}/24`,
        });
        const nets = vi.spyOn(os, 'networkInterfaces').mockReturnValue({
            enp5s0: [adapter('10.77.0.1')],
            wlan0: [adapter('192.168.1.9')],
        });
        const routes = vi
            .spyOn(currentOs().network, 'defaultRoutes')
            .mockResolvedValueOnce([{ by: 'adapter', name: 'wlan0' }])
            .mockResolvedValueOnce([{ by: 'adapter', name: 'enp5s0' }]);
        try {
            const https = daemonHttps(
                { configDir },
                { serve: () => undefined, mdnsFqdn: 'gameslate-pc.local' },
            );
            await https.refresh();
            expect(https.address).toBe('192.168.1.9');
            await https.refresh();
            expect(https.address).toBe('10.77.0.1');
        } finally {
            nets.mockRestore();
            routes.mockRestore();
        }
    });
});
