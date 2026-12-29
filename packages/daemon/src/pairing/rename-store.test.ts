import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PairingStore } from './store.js';

/* PAIRING-139: the typed name is kept beside the guess, in pairing.json. */

const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const NOW = Date.UTC(2026, 11, 29, 21);
const folders: string[] = [];
afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const open = (configDir: string) =>
    new PairingStore({ configDir, now: () => NOW, monotonic: () => 1_000 });

function oneDevice() {
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-names-'));
    folders.push(configDir);
    const store = open(configDir);
    const paired = store.spendCode(store.addCode().code, '192.168.1.40', IPAD);
    if (paired.kind !== 'paired') throw new Error(`the code didn't pair: ${paired.kind}`);
    const file = path.join(configDir, 'pairing.json');
    const read = () =>
        JSON.parse(fs.readFileSync(file, 'utf8')) as { devices: Record<string, unknown>[] };
    return { configDir, store, id: paired.device.id, secret: paired.secret, file, read };
}

describe('a device’s typed name in the store (PAIRING-139)', () => {
    it('PAIRING-139: it is a field of its own beside the guess, and changes nothing else of the device', () => {
        const s = oneDevice();
        const before = s.read();
        expect(s.store.rename(s.id, 'Joshua’s iPad')).toBe(true);
        expect(s.read()).toEqual({
            ...before,
            devices: [{ ...before.devices[0], givenName: 'Joshua’s iPad' }],
        });
        expect(s.store.deviceFor(s.secret)).toMatchObject({
            name: 'iPad · Safari',
            givenName: 'Joshua’s iPad',
        });
    });

    it('PAIRING-139: it lasts over a restart, and through the writes that follow', () => {
        const s = oneDevice();
        s.store.rename(s.id, 'Joshua’s iPad');
        const again = open(s.configDir);
        expect(again.devices()[0]).toMatchObject({ givenName: 'Joshua’s iPad' });
        again.makeMain(s.id);
        expect(open(s.configDir).devices()[0]).toMatchObject({ givenName: 'Joshua’s iPad' });
    });

    it('PAIRING-139: taken away, the field is gone and the guess is all there is', () => {
        const s = oneDevice();
        const before = s.read();
        s.store.rename(s.id, 'Joshua’s iPad');
        expect(s.store.rename(s.id, null)).toBe(true);
        expect(s.read()).toEqual(before);
        expect(s.store.devices()[0]).not.toHaveProperty('givenName');
    });

    it('PAIRING-139: a file from before reads as it did', () => {
        const s = oneDevice();
        expect(s.read().devices[0]).not.toHaveProperty('givenName');
        expect(open(s.configDir).devices()).toEqual(s.store.devices());
    });

    it('PAIRING-139: a write that fails changes nothing, here and after a restart', () => {
        const s = oneDevice();
        s.store.rename(s.id, 'Before');
        vi.spyOn(fs, 'writeFileSync').mockImplementationOnce(() => {
            throw new Error('disk full');
        });
        expect(() => s.store.rename(s.id, 'After')).toThrow('disk full');
        expect(s.store.devices()[0]?.givenName).toBe('Before');
        expect(open(s.configDir).devices()[0]?.givenName).toBe('Before');
    });

    it('PAIRING-139: an id that is not paired names nothing and writes nothing', () => {
        const s = oneDevice();
        const writes = vi.spyOn(fs, 'writeFileSync');
        expect(s.store.rename('ffffffffffffffff', 'x')).toBe(false);
        expect(writes).not.toHaveBeenCalled();
    });

    it('PAIRING-138: a name put into the file by hand that breaks the rule is not shown, and the device stays paired', () => {
        const s = oneDevice();
        const held = s.read();
        const [device] = held.devices;
        for (const givenName of ['iPad\u001b[2K', 'x'.repeat(41), '', 7]) {
            fs.writeFileSync(
                s.file,
                JSON.stringify({ ...held, devices: [{ ...device, givenName }] }),
            );
            const [read] = open(s.configDir).devices();
            expect(read).toMatchObject({ id: s.id, name: 'iPad · Safari' });
            expect(read).not.toHaveProperty('givenName');
        }
    });
});
