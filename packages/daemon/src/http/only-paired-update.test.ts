import { createHash } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameSlateDaemon } from '../server.js';
import { wallClockMs } from '@gameslate/sources';

/*
 * A GameSlate updated from the version before "only a paired device gets in" (PAIRING-78,
 * docs/specs/only-paired.md): its pairing.json is read as it is, its paired devices still work, and
 * a device that only ever looked, so has no record and no cookie, is refused.
 */

const START_TIMEOUT_MS = 60_000;
const HTTPS_NAME = 'gamingpc.local';
const DEVICE_ID = '0123456789abcdef';
const SECRET = 'S'.repeat(43);

function networkAddress(): string {
    for (const addrs of Object.values(os.networkInterfaces()))
        for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
    throw new Error('these tests need a network address on this machine (none is up)');
}
const LAN = networkAddress();

describe('an update keeps its paired devices and refuses a device that only looked (PAIRING-78)', () => {
    let dir = '';
    let daemon: GameSlateDaemon;
    let ca = '';

    const ask = (cookie?: string) =>
        new Promise<number>((resolve, reject) => {
            const options = {
                host: LAN,
                servername: HTTPS_NAME,
                port: daemon.port,
                ca,
                agent: false,
                path: '/api/disc',
                headers: {
                    host: `${HTTPS_NAME}:${daemon.port}`,
                    ...(cookie === undefined ? {} : { cookie }),
                },
            };
            https
                .get(options, res => {
                    res.resume();
                    resolve(res.statusCode ?? 0);
                })
                .on('error', reject);
        });

    beforeAll(async () => {
        for (const level of ['log', 'warn', 'error', 'info', 'debug'] as const)
            vi.spyOn(console, level).mockImplementation(() => undefined);
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-update-paired-'));
        fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html></html>');
        /* the file as the version before wrote it: devices and a primary device, already migrated */
        fs.writeFileSync(
            path.join(dir, 'pairing.json'),
            JSON.stringify({
                devices: [
                    {
                        id: DEVICE_ID,
                        secretHash: createHash('sha256').update(SECRET, 'utf8').digest('hex'),
                        name: 'iPad · Safari',
                        pairedAt: wallClockMs(),
                        lastSeen: wallClockMs(),
                    },
                ],
                primary: { kind: 'device', id: DEVICE_ID, claimedAt: wallClockMs() },
                migrated: true,
            }),
        );
        daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: dir,
            configDir: dir,
            ipcSocketPath: null,
            network: { saved: true, fixed: false },
            startMdns: () => () => undefined,
            pcNames: () => Promise.resolve({ httpsName: HTTPS_NAME, ip: LAN }),
        });
        await daemon.start();
        ca = fs.readFileSync(path.join(dir, 'tls', 'authority.pem'), 'utf8');
    }, START_TIMEOUT_MS);
    afterAll(async () => {
        await daemon.stop();
        fs.rmSync(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it('PAIRING-78: the paired device still works, and a request with no cookie is refused', async () => {
        expect(await ask(`__Host-gameslate-device=${SECRET}`)).toBe(200);
        expect(await ask()).toBe(403);
        expect(await ask('__Host-gameslate-device=not-a-device-secret')).toBe(403);
    });

    it('PAIRING-78: the file is read as it was, nothing migrated or removed', () => {
        const file = JSON.parse(fs.readFileSync(path.join(dir, 'pairing.json'), 'utf8')) as {
            devices: { id: string }[];
        };
        expect(file.devices.map(d => d.id)).toEqual([DEVICE_ID]);
    });
});
