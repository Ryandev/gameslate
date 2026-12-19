import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CODE_LIFETIME_MS,
    DEVICE_LIFETIME_MS,
    PairingStore,
    WRONG_CODE_WINDOW_MS,
    WRONG_CODES_ALLOWED,
} from './pairing-store.js';

/*
 * The paired devices and pending codes (PAIRING-11, 13..15, 18, 22, 26), on clocks the test
 * moves: the wall clock for "Last seen", the monotonic one for code lifetimes and the throttle.
 */

const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const PHONE = '192.168.1.40';

const folders: string[] = [];
afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function storeIn(dir?: string) {
    const configDir = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pairing-'));
    if (dir === undefined) folders.push(configDir);
    const clock = { wall: Date.UTC(2026, 11, 18, 21), mono: 1_000 };
    const store = new PairingStore({
        configDir,
        now: () => clock.wall,
        monotonic: () => clock.mono,
    });
    return { store, clock, configDir };
}

function pairOne(s: ReturnType<typeof storeIn>, address = PHONE) {
    const { code } = s.store.addCode();
    const outcome = s.store.spendCode(code, address, IPAD);
    if (outcome.kind !== 'paired') throw new Error(`the code didn't pair: ${outcome.kind}`);
    return outcome;
}

describe('Add a device', () => {
    it('PAIRING-11: a code pairs a device once, with its own secret, and is spent', () => {
        const s = storeIn();
        const { code } = s.store.addCode();
        const first = s.store.spendCode(code, PHONE, IPAD);
        expect(first).toMatchObject({ kind: 'paired', device: { name: 'iPad · Safari' } });
        expect(s.store.spendCode(code, PHONE, IPAD)).toEqual({ kind: 'refused' });
        expect(s.store.devices()).toHaveLength(1);
        expect(s.store.pendingCodes()).toEqual([]);
    });

    it('PAIRING-11: a code works for 5 minutes on the monotonic clock, and a wall-clock step moves nothing', () => {
        const s = storeIn();
        const { code } = s.store.addCode();
        s.clock.wall -= 60 * 60_000;
        s.clock.mono += CODE_LIFETIME_MS - 1;
        expect(s.store.pendingCodes()).toEqual([{ id: expect.any(String), expiresInMs: 1 }]);
        s.clock.mono += 1;
        expect(s.store.spendCode(code, PHONE, IPAD)).toEqual({ kind: 'refused' });
        expect(CODE_LIFETIME_MS).toBe(5 * 60_000);
    });

    it('PAIRING-11: a cancelled code pairs nothing', () => {
        const s = storeIn();
        const { code, id } = s.store.addCode();
        expect(s.store.cancelCode(id)).toBe(true);
        expect(s.store.spendCode(code, PHONE, IPAD)).toEqual({ kind: 'refused' });
    });

    it('PAIRING-26: codes are 128 bits and secrets 256, from the random source, never alike', () => {
        const s = storeIn();
        const { code } = s.store.addCode();
        expect(Buffer.from(code, 'base64url')).toHaveLength(16);
        const a = pairOne(s);
        const b = pairOne(s);
        expect(Buffer.from(a.secret, 'base64url')).toHaveLength(32);
        expect(a.secret).not.toBe(b.secret);
        expect(a.device.id).not.toBe(b.device.id);
    });

    it('PAIRING-26: after 5 wrong codes from one address it is slowed, even for a right code, until the window ends', () => {
        const s = storeIn();
        const { code } = s.store.addCode();
        for (let i = 0; i < WRONG_CODES_ALLOWED; i++)
            expect(s.store.spendCode('A'.repeat(22), PHONE, IPAD)).toEqual({ kind: 'refused' });
        expect(s.store.spendCode(code, PHONE, IPAD)).toEqual({
            kind: 'slowed',
            retryInMs: WRONG_CODE_WINDOW_MS,
        });
        /* another address isn't slowed */
        expect(s.store.spendCode('B'.repeat(22), '192.168.1.41', IPAD).kind).toBe('refused');
        s.clock.mono += WRONG_CODE_WINDOW_MS;
        s.store.addCode();
        const again = s.store.addCode();
        expect(s.store.spendCode(again.code, PHONE, IPAD).kind).toBe('paired');
    });
});

describe('the device cookie', () => {
    it('PAIRING-26: the PC keeps only the secret’s hash', () => {
        const s = storeIn();
        const { secret } = pairOne(s);
        const file = fs.readFileSync(path.join(s.configDir, 'pairing.json'), 'utf8');
        expect(file).not.toContain(secret);
        expect(fs.statSync(path.join(s.configDir, 'pairing.json')).mode & 0o777).toBe(0o600);
    });

    it('PAIRING-26: a secret it made finds its device; any other secret, or none, finds nothing', () => {
        const s = storeIn();
        const { secret, device } = pairOne(s);
        expect(s.store.deviceFor(secret)?.id).toBe(device.id);
        expect(s.store.deviceFor(undefined)).toBeNull();
        expect(s.store.deviceFor('x'.repeat(43))).toBeNull();
        expect(s.store.deviceFor(`${secret}x`)).toBeNull();
    });

    it('PAIRING-13: a visit renews "Last seen", and the devices survive a restart', () => {
        const s = storeIn();
        const { secret, device } = pairOne(s);
        s.clock.wall += 60 * 60_000;
        s.store.deviceFor(secret);
        const again = storeIn(s.configDir);
        expect(again.store.devices()).toEqual([
            { id: device.id, name: 'iPad · Safari', lastSeen: s.clock.wall },
        ]);
    });

    it('PAIRING-15: a device unseen for 400 days is unpaired and dropped from the list', () => {
        const s = storeIn();
        const { secret } = pairOne(s);
        s.clock.wall += DEVICE_LIFETIME_MS + 1;
        expect(s.store.devices()).toEqual([]);
        expect(s.store.deviceFor(secret)).toBeNull();
    });
});

describe('Remove and Reset', () => {
    it('PAIRING-14: a removed device’s secret finds nothing at once', () => {
        const s = storeIn();
        const { secret, device } = pairOne(s);
        expect(s.store.remove(device.id)).toBe(true);
        expect(s.store.deviceFor(secret)).toBeNull();
        expect(storeIn(s.configDir).store.devices()).toEqual([]);
    });

    it('PAIRING-18: reset removes every device and pending code', () => {
        const s = storeIn();
        const a = pairOne(s);
        const { code } = s.store.addCode();
        s.store.reset();
        expect(s.store.devices()).toEqual([]);
        expect(s.store.deviceFor(a.secret)).toBeNull();
        expect(s.store.spendCode(code, PHONE, IPAD)).toEqual({ kind: 'refused' });
    });

    it("PAIRING-18, TRAY-13: a reset whose file can't be written throws and changes nothing", () => {
        const s = storeIn();
        const a = pairOne(s);
        const { code } = s.store.addCode();
        fs.chmodSync(s.configDir, 0o500);
        try {
            expect(() => s.store.reset()).toThrow();
        } finally {
            fs.chmodSync(s.configDir, 0o700);
        }
        expect(s.store.devices()).toHaveLength(1);
        expect(s.store.deviceFor(a.secret)).not.toBeNull();
        expect(s.store.spendCode(code, PHONE, IPAD).kind).toBe('paired');
    });

    it("TRAY-13: a reset whose file can't be replaced leaves no new copy of it behind", () => {
        const s = storeIn();
        pairOne(s);
        const file = path.join(s.configDir, 'pairing.json');
        fs.rmSync(file);
        /* a folder in its place: the new file is written, and no rename replaces a folder */
        fs.mkdirSync(path.join(file, 'held'), { recursive: true });
        expect(() => s.store.reset()).toThrow();
        expect(fs.readdirSync(s.configDir)).toEqual(['pairing.json']);
        expect(s.store.devices()).toHaveLength(1);
    });

    it('fails loud on a paired-devices file it can’t read, never taking it as none', () => {
        const s = storeIn();
        fs.writeFileSync(path.join(s.configDir, 'pairing.json'), '{"devices": [{"id": 1}]}');
        expect(() => storeIn(s.configDir)).toThrow(/can't be read. Remove the file/);
    });
});
