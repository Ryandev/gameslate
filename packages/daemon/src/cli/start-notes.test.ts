import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { currentOs, osFor, startGivenOs } from '@mabelguide/sources';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PortTakenError } from '../network/listeners.js';
import { PORT_TAKEN_EXIT, startingConfig, startOrStop } from './start-notes.js';

afterEach(() => vi.restoreAllMocks());

/* any host: the address is asked of the OS, and a Mac has no answer */
beforeAll(() => void startGivenOs(osFor('linux')));

describe('the start’s warning that the PC’s address changed (OSNET-07)', () => {
    it('OSNET-07: compares and names the address the QR code gives, not the first adapter’s', async () => {
        const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-start-notes-'));
        const at = (address: string): os.NetworkInterfaceInfo => ({
            address,
            family: 'IPv4',
            internal: false,
            netmask: '255.255.255.0',
            mac: '00:00:00:00:00:00',
            cidr: `${address}/24`,
        });
        const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const nets = vi.spyOn(os, 'networkInterfaces');
        vi.spyOn(currentOs().network, 'defaultRoutes').mockResolvedValue([
            { by: 'adapter', name: 'wlan0' },
        ]);
        try {
            nets.mockReturnValue({ enp5s0: [at('10.77.0.1')], wlan0: [at('192.168.1.9')] });
            const first = await startingConfig(configDir);
            expect(first).toEqual({ config: { lastKnownIp: '192.168.1.9' }, firstRun: true });
            nets.mockReturnValue({ enp5s0: [at('10.77.0.2')], wlan0: [at('192.168.1.9')] });
            await startingConfig(configDir);
            expect(said).not.toHaveBeenCalled();
            nets.mockReturnValue({ enp5s0: [at('10.77.0.2')], wlan0: [at('192.168.1.12')] });
            await startingConfig(configDir);
            expect(String(said.mock.calls[0])).toContain('from 192.168.1.9 to 192.168.1.12!');
        } finally {
            fs.rmSync(configDir, { recursive: true, force: true });
        }
    });
});

describe('the start when the port is taken (LINUXINSTALL-38)', () => {
    it('LINUXINSTALL-38 (a): says one plain line and stops with exit 98, no stack', async () => {
        const lines: string[] = [];
        vi.spyOn(console, 'error').mockImplementation(
            (...a: unknown[]) => void lines.push(a.join(' ')),
        );
        const exits: number[] = [];
        await startOrStop(
            () => Promise.reject(new PortTakenError(4310)),
            code => void exits.push(code),
        );
        expect(PORT_TAKEN_EXIT).toBe(98);
        expect(exits).toEqual([98]);
        expect(lines).toEqual(['Another program is using port 4310.']);
    });

    it('LINUXINSTALL-38 (a): any other failure to start is still thrown', async () => {
        const boom = new Error('boom');
        await expect(
            startOrStop(
                () => Promise.reject(boom),
                () => undefined,
            ),
        ).rejects.toBe(boom);
    });

    it('LINUXINSTALL-38 (a): a start that works exits nothing', async () => {
        const exits: number[] = [];
        await startOrStop(
            () => Promise.resolve(),
            code => void exits.push(code),
        );
        expect(exits).toEqual([]);
    });
});
