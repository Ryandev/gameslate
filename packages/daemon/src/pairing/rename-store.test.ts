import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_LIFETIME_MS, PairingStore } from './store.js';

/* PAIRING-139: the typed names are kept apart from the guess, in device-names.json. */

const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const NOW = Date.UTC(2026, 11, 29, 21);
const folders: string[] = [];
afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const open = (configDir: string, now = NOW) =>
    new PairingStore({ configDir, now: () => now, monotonic: () => 1_000 });

function oneDevice() {
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-names-'));
    folders.push(configDir);
    const store = open(configDir);
    const paired = store.spendCode(store.addCode().code, '192.168.1.40', IPAD);
    if (paired.kind !== 'paired') throw new Error(`the code didn't pair: ${paired.kind}`);
    const file = path.join(configDir, 'pairing.json');
    const namesFile = path.join(configDir, 'device-names.json');
    const names = (): unknown =>
        fs.existsSync(namesFile) ? JSON.parse(fs.readFileSync(namesFile, 'utf8')) : null;
    const read = () =>
        JSON.parse(fs.readFileSync(file, 'utf8')) as { devices: Record<string, unknown>[] };
    return {
        configDir,
        store,
        id: paired.device.id,
        secret: paired.secret,
        read,
        namesFile,
        names,
    };
}

describe('a device’s typed name in the store (PAIRING-139)', () => {
    it('PAIRING-139: it is in a file of its own, for the player alone, and the devices’ file is as an older GameSlate reads it', () => {
        const s = oneDevice();
        const before = s.read();
        expect(s.store.rename(s.id, 'Joshua’s iPad')).toBe(true);
        expect(s.names()).toEqual({ [s.id]: 'Joshua’s iPad' });
        /* Windows has no such mode: a file reads as open to all */
        const mode = process.platform === 'win32' ? 0o666 : 0o600;
        expect(fs.statSync(s.namesFile).mode & 0o777).toBe(mode);
        s.store.addCode();
        s.store.makeMain(s.id);
        expect(s.read()).toEqual({ ...before, primary: expect.anything() as unknown });
        expect(Object.keys(s.read().devices[0] ?? {}).sort()).toEqual([
            'id',
            'lastSeen',
            'name',
            'pairedAt',
            'secretHash',
        ]);
        expect(s.store.deviceFor(s.secret)).toMatchObject({
            name: 'iPad · Safari',
            givenName: 'Joshua’s iPad',
        });
        expect(fs.readdirSync(s.configDir).sort()).toEqual(['device-names.json', 'pairing.json']);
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
        expect(s.names()).toBeNull();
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

    it('PAIRING-138: a name put into the file by hand that breaks the rule is not shown, and the others are', () => {
        const s = oneDevice();
        const other = s.store.spendCode(s.store.addCode().code, '192.168.1.41', IPAD);
        if (other.kind !== 'paired') throw new Error('the second code didn’t pair');
        for (const name of ['iPad\u001b[2K', 'x'.repeat(41), '', 7]) {
            fs.writeFileSync(
                s.namesFile,
                JSON.stringify({ [s.id]: name, [other.device.id]: 'Kitchen' }),
            );
            const read = open(s.configDir).devices();
            expect(read.find(d => d.id === s.id)).not.toHaveProperty('givenName');
            expect(read.find(d => d.id === other.device.id)?.givenName).toBe('Kitchen');
        }
    });

    it('PAIRING-139: a names file that can’t be read is said, naming no device, and no device is unpaired', () => {
        const s = oneDevice();
        const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        for (const text of ['{"x": "Joshua’s', '["Joshua’s iPad"]', 'null']) {
            fs.writeFileSync(s.namesFile, text);
            said.mockClear();
            expect(open(s.configDir).devices()).toEqual(s.store.devices());
            expect(said).toHaveBeenCalledOnce();
            expect(String(said.mock.calls[0])).toContain("device-names.json can't be read");
            expect(String(said.mock.calls[0])).not.toContain('Joshua');
        }
    });
});

describe('the name goes with its device (PAIRING-139)', () => {
    const named = () => {
        const s = oneDevice();
        const other = s.store.spendCode(s.store.addCode().code, '192.168.1.41', IPAD);
        if (other.kind !== 'paired') throw new Error('the second code didn’t pair');
        s.store.rename(s.id, 'Going');
        s.store.rename(other.device.id, 'Staying');
        return { ...s, stays: { [other.device.id]: 'Staying' } };
    };

    it('PAIRING-139: Remove takes it out of the file, and leaves the others', () => {
        const s = named();
        s.store.remove(s.id);
        expect(s.names()).toEqual(s.stays);
    });

    it('PAIRING-139: a factory reset takes them all, file and all', () => {
        const s = named();
        s.store.reset();
        expect(s.names()).toBeNull();
    });

    it('PAIRING-139: a device dropped for its age takes its name, and so does one unpaired by removing the devices’ file', () => {
        const aged = named();
        aged.store.makeMain(aged.id);
        open(aged.configDir, NOW + DEVICE_LIFETIME_MS + 1);
        expect(aged.names()).toEqual({ [aged.id]: 'Going' });
        const fresh = named();
        fs.rmSync(path.join(fresh.configDir, 'pairing.json'));
        open(fresh.configDir);
        expect(fresh.names()).toBeNull();
    });

    it('PAIRING-139, PAIRING-140: a name that can’t be taken out stops no removal, is said without the name, and goes at the next start', () => {
        const s = named();
        const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const rename = fs.renameSync.bind(fs);
        const locked = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
            if (to === s.namesFile) throw new Error(`busy: ${String(to)}`);
            rename(from, to);
        });
        expect(s.store.remove(s.id)).toBe(true);
        expect(s.store.devices().map(d => d.givenName)).toEqual(['Staying']);
        expect(said).toHaveBeenCalledOnce();
        expect(String(said.mock.calls[0])).not.toContain('Going');
        expect(s.names()).toHaveProperty(s.id);
        locked.mockRestore();
        open(s.configDir);
        expect(s.names()).toEqual(s.stays);
    });
});
