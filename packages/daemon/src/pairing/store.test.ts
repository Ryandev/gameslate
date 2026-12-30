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
} from './store.js';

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

    it('PAIRING-11, 75: a code works for 15 minutes on the monotonic clock, and a wall-clock step moves nothing', () => {
        const s = storeIn();
        const { code } = s.store.addCode();
        s.clock.wall -= 60 * 60_000;
        s.clock.mono += CODE_LIFETIME_MS - 1;
        expect(s.store.pendingCodes()).toEqual([
            { id: expect.any(String), expiresInMs: 1, typedUsedUp: false },
        ]);
        s.clock.mono += 1;
        expect(s.store.spendCode(code, PHONE, IPAD)).toEqual({ kind: 'refused' });
        expect(CODE_LIFETIME_MS).toBe(15 * 60_000);
    });

    it('PAIRING-83: a code ends when the wall clock says 15 minutes passed, though the monotonic clock slept', () => {
        const s = storeIn();
        const { code } = s.store.addCode();
        s.clock.wall += CODE_LIFETIME_MS - 1;
        expect(s.store.pendingCodes()).toEqual([
            { id: expect.any(String), expiresInMs: 1, typedUsedUp: false },
        ]);
        s.clock.wall += 1;
        expect(s.store.pendingCodes()).toEqual([]);
        expect(s.store.spendCode(code, PHONE, IPAD)).toEqual({ kind: 'refused' });
    });

    it('PAIRING-83: a wall clock stepped back an hour does not keep a code past the monotonic 15 minutes', () => {
        const s = storeIn();
        const { code } = s.store.addCode();
        s.clock.wall -= 60 * 60_000;
        s.clock.mono += CODE_LIFETIME_MS;
        expect(s.store.pendingCodes()).toEqual([]);
        expect(s.store.spendCode(code, PHONE, IPAD)).toEqual({ kind: 'refused' });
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
            { id: device.id, name: 'iPad · Safari', main: false, lastSeen: s.clock.wall },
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

    it("PAIRING-62: a factory reset whose file can't be written changes nothing: the primary device and the others stay", () => {
        const s = storeIn();
        const other = pairOne(s);
        const claim = s.store.claimForDevice(IPAD, null);
        if (claim.kind !== 'claimed' || claim.device === null) throw new Error('not claimed');
        const { code } = s.store.addCode();
        fs.chmodSync(s.configDir, 0o500);
        try {
            expect(() => s.store.reset()).toThrow();
        } finally {
            fs.chmodSync(s.configDir, 0o700);
        }
        expect(s.store.main()).toEqual({ kind: 'device', id: claim.device.id });
        expect(s.store.devices()).toHaveLength(2);
        expect(s.store.deviceFor(other.secret)).not.toBeNull();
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

describe('the first device to load claims GameSlate (PAIRING-59, 60)', () => {
    const fileOf = (s: ReturnType<typeof storeIn>) =>
        fs.readFileSync(path.join(s.configDir, 'pairing.json'), 'utf8');

    it('PAIRING-59: GameSlate has no primary device until one claims, and a fresh folder is fresh', () => {
        const s = storeIn();
        expect(s.store.main()).toEqual({ kind: 'none' });
        expect(fs.existsSync(path.join(s.configDir, 'pairing.json'))).toBe(false);
    });

    it("PAIRING-59: the PC's own page claims with no key, and the claim is in the file when it returns", () => {
        const s = storeIn();
        expect(s.store.claimForPc()).toEqual({ kind: 'claimed', device: null, secret: null });
        expect(JSON.parse(fileOf(s))).toMatchObject({ primary: { kind: 'pc' }, devices: [] });
        expect(s.store.main()).toEqual({ kind: 'pc' });
        /* a restart keeps it */
        expect(storeIn(s.configDir).store.main()).toEqual({ kind: 'pc' });
    });

    it('PAIRING-59: a device claims with a key of its own, marked in its record, and only the hash is kept', () => {
        const s = storeIn();
        const claim = s.store.claimForDevice(IPAD, null);
        if (claim.kind !== 'claimed' || claim.device === null || claim.secret === null)
            throw new Error(`not claimed with a key: ${JSON.stringify(claim)}`);
        expect(claim.device).toMatchObject({ name: 'iPad · Safari', main: true });
        expect(Buffer.from(claim.secret, 'base64url')).toHaveLength(32);
        expect(s.store.main()).toEqual({ kind: 'device', id: claim.device.id });
        expect(s.store.deviceFor(claim.secret)).toMatchObject({ id: claim.device.id, main: true });
        expect(fileOf(s)).not.toContain(claim.secret);
        expect(JSON.parse(fileOf(s))).toMatchObject({
            primary: { kind: 'device', id: claim.device.id },
        });
        const again = storeIn(s.configDir);
        expect(again.store.main()).toEqual({ kind: 'device', id: claim.device.id });
        expect(again.store.deviceFor(claim.secret)?.main).toBe(true);
    });

    it('PAIRING-59: the first claim wins; a second, from the PC or a device, is taken and changes nothing', () => {
        const s = storeIn();
        const first = s.store.claimForDevice(IPAD, null);
        const before = fileOf(s);
        expect(
            s.store.claimForDevice('Mozilla/5.0 (Linux; Android 14) Chrome/120.0', null),
        ).toEqual({
            kind: 'taken',
        });
        expect(s.store.claimForPc()).toEqual({ kind: 'taken' });
        expect(fileOf(s)).toBe(before);
        expect(s.store.devices()).toHaveLength(1);
        const pc = storeIn();
        pc.store.claimForPc();
        expect(pc.store.claimForDevice(IPAD, null)).toEqual({ kind: 'taken' });
        expect(pc.store.devices()).toEqual([]);
        expect(first.kind).toBe('claimed');
    });

    it("PAIRING-59: a claim whose file can't be written claims nothing, and the next claim may win", () => {
        const s = storeIn();
        fs.chmodSync(s.configDir, 0o500);
        try {
            expect(() => s.store.claimForDevice(IPAD, null)).toThrow();
            expect(() => s.store.claimForPc()).toThrow();
        } finally {
            fs.chmodSync(s.configDir, 0o700);
        }
        expect(s.store.main()).toEqual({ kind: 'none' });
        expect(s.store.devices()).toEqual([]);
        expect(s.store.claimForPc().kind).toBe('claimed');
    });

    it('PAIRING-59: a hostile User-Agent names the primary device only by the core’s own words', () => {
        const s = storeIn();
        const hostile = `<img src=x onerror=alert(1)> ${'A'.repeat(50_000)}`;
        const claim = s.store.claimForDevice(hostile, null);
        expect(claim).toMatchObject({ kind: 'claimed', device: { name: 'Device' } });
        expect(fileOf(s)).not.toContain('onerror');
        expect(fileOf(s).length).toBeLessThan(2_000);
    });

    it('PAIRING-121: a Mac with touch is named iPad by a claim and by a spent code; without touch, Mac', () => {
        const MAC =
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15';
        const touchClaim = storeIn().store.claimForDevice(MAC, null, true);
        expect(touchClaim).toMatchObject({ device: { name: 'iPad · Safari' } });
        const plainClaim = storeIn().store.claimForDevice(MAC, null, false);
        expect(plainClaim).toMatchObject({ device: { name: 'Mac · Safari' } });
        const s = storeIn();
        const { code } = s.store.addCode();
        expect(s.store.spendCode(code, PHONE, MAC, true)).toMatchObject({
            kind: 'paired',
            device: { name: 'iPad · Safari' },
        });
        const { code: again } = s.store.addCode();
        expect(s.store.spendCode(again, PHONE, MAC, undefined)).toMatchObject({
            device: { name: 'Mac · Safari' },
        });
    });

    it('PAIRING-59: a device that is already paired claims as itself, with the key it has', () => {
        const s = storeIn();
        const paired = pairOne(s);
        const claim = s.store.claimForDevice(IPAD, paired.device);
        expect(claim).toMatchObject({
            kind: 'claimed',
            secret: null,
            device: { id: paired.device.id },
        });
        expect(s.store.devices()).toHaveLength(1);
        expect(s.store.deviceFor(paired.secret)?.main).toBe(true);
    });

    it('PAIRING-60: the primary device is marked in the list, and Remove refuses it', () => {
        const s = storeIn();
        const other = pairOne(s);
        const claim = s.store.claimForDevice(IPAD, null);
        if (claim.kind !== 'claimed' || claim.device === null) throw new Error('not claimed');
        expect(s.store.devices().map(d => [d.id, d.main])).toEqual(
            expect.arrayContaining([
                [claim.device.id, true],
                [other.device.id, false],
            ]),
        );
        const mainId = claim.device.id;
        expect(s.store.isMain(mainId)).toBe(true);
        expect(() => s.store.remove(mainId)).toThrow(/factory reset/);
        expect(s.store.remove(other.device.id)).toBe(true);
        expect(s.store.main()).toEqual({ kind: 'device', id: mainId });
    });

    it('PAIRING-18, 62: a reset of everything, as the PC asks it, takes the primary device too', () => {
        for (const claim of ['pc', 'device'] as const) {
            const s = storeIn();
            pairOne(s);
            if (claim === 'pc') s.store.claimForPc();
            else s.store.claimForDevice(IPAD, null);
            s.store.reset();
            expect(s.store.devices()).toEqual([]);
            expect(s.store.main()).toEqual({ kind: 'none' });
            const again = storeIn(s.configDir);
            expect(again.store.main()).toEqual({ kind: 'none' });
            expect(again.store.claimForPc().kind).toBe('claimed');
        }
    });

    it('PAIRING-59: the primary device never ages out, whatever the clock does, and GameSlate never reopens its claim', () => {
        const s = storeIn();
        const claim = s.store.claimForDevice(IPAD, null);
        if (claim.kind !== 'claimed' || claim.device === null || claim.secret === null)
            throw new Error('not claimed');
        const other = pairOne(s);
        s.clock.wall += DEVICE_LIFETIME_MS + 1;
        /* the others age out; the primary device stays, listed, known by its key and claimed */
        expect(s.store.devices().map(d => d.id)).toEqual([claim.device.id]);
        expect(s.store.deviceFor(other.secret)).toBeNull();
        expect(s.store.deviceFor(claim.secret)?.main).toBe(true);
        expect(s.store.main()).toEqual({ kind: 'device', id: claim.device.id });
        /* a clock that jumps years ahead at start changes nothing either */
        s.clock.wall += 5 * DEVICE_LIFETIME_MS;
        const restarted = storeIn(s.configDir);
        restarted.clock.wall = s.clock.wall;
        const later = new PairingStore({
            configDir: s.configDir,
            now: () => restarted.clock.wall,
            monotonic: () => 0,
        });
        expect(later.main()).toEqual({ kind: 'device', id: claim.device.id });
        expect(later.devices().map(d => d.id)).toEqual([claim.device.id]);
        expect(later.claimForPc()).toEqual({ kind: 'taken' });
    });

    it('fails loud on a primary device the file does not list, never taking it as none', () => {
        const s = storeIn();
        fs.writeFileSync(
            path.join(s.configDir, 'pairing.json'),
            JSON.stringify({
                devices: [],
                primary: { kind: 'device', id: 'a'.repeat(16), claimedAt: 0 },
            }),
        );
        expect(() => storeIn(s.configDir)).toThrow(/primary device that isn't listed/);
    });
});

describe('a GameSlate paired before the primary device existed (PAIRING-66)', () => {
    /* what a build from before the mark left: the same file without it, read again */
    function asBuiltBefore(s: ReturnType<typeof storeIn>) {
        const file = path.join(s.configDir, 'pairing.json');
        const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
        delete stored.migrated;
        fs.writeFileSync(file, JSON.stringify(stored));
        return storeIn(s.configDir);
    }

    it('PAIRING-66: devices and no primary device are removed once, with their pending codes, and no primary device results', () => {
        const s = storeIn();
        pairOne(s);
        pairOne(s);
        const old = asBuiltBefore(s);
        old.store.addCode();
        expect(old.store.migrateToFirstDevice()).toBe(true);
        expect(old.store.devices()).toEqual([]);
        expect(old.store.pendingCodes()).toEqual([]);
        expect(old.store.main()).toEqual({ kind: 'none' });
        const file = path.join(s.configDir, 'pairing.json');
        expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ devices: [], migrated: true });
        /* the next start finds none left */
        expect(storeIn(s.configDir).store.migrateToFirstDevice()).toBe(false);
    });

    it('PAIRING-66: a fresh folder is untouched, with no file written', () => {
        const s = storeIn();
        expect(s.store.migrateToFirstDevice()).toBe(false);
        expect(fs.existsSync(path.join(s.configDir, 'pairing.json'))).toBe(false);
    });

    it('PAIRING-66: a GameSlate with a primary device keeps every device', () => {
        for (const claim of ['pc', 'device'] as const) {
            const s = storeIn();
            pairOne(s);
            if (claim === 'pc') s.store.claimForPc();
            else s.store.claimForDevice(IPAD, null);
            const before = s.store.devices().length;
            expect(s.store.migrateToFirstDevice()).toBe(false);
            expect(s.store.devices()).toHaveLength(before);
            expect(s.store.main().kind).toBe(claim);
        }
    });

    it('PAIRING-66: the mark is in every file written, so devices paired from the PC before any claim survive a restart', () => {
        const s = storeIn();
        pairOne(s);
        expect(
            JSON.parse(fs.readFileSync(path.join(s.configDir, 'pairing.json'), 'utf8')),
        ).toMatchObject({
            migrated: true,
        });
        const again = storeIn(s.configDir);
        expect(again.store.migrateToFirstDevice()).toBe(false);
        expect(again.store.devices()).toHaveLength(1);
    });

    it('PAIRING-66: devices left with no primary device by anything else are kept: the file says it is done', () => {
        const s = storeIn();
        pairOne(s);
        s.store.claimForPc();
        /* the primary device gone, others remain: as a file edited by hand or an older build leaves it */
        const file = path.join(s.configDir, 'pairing.json');
        const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
        delete stored.primary;
        fs.writeFileSync(file, JSON.stringify(stored));
        const again = storeIn(s.configDir);
        expect(again.store.migrateToFirstDevice()).toBe(false);
        expect(again.store.devices()).toHaveLength(1);
    });

    it('PAIRING-66: an old file with no devices is marked done once, so a device added after it survives', () => {
        const s = storeIn();
        fs.writeFileSync(path.join(s.configDir, 'pairing.json'), JSON.stringify({ devices: [] }));
        const old = storeIn(s.configDir);
        expect(old.store.migrateToFirstDevice()).toBe(false);
        pairOne(old);
        const again = storeIn(s.configDir);
        expect(again.store.migrateToFirstDevice()).toBe(false);
        expect(again.store.devices()).toHaveLength(1);
    });

    it("PAIRING-66: a file that can't be written throws and removes nothing", () => {
        const s = storeIn();
        const a = pairOne(s);
        const old = asBuiltBefore(s);
        fs.chmodSync(s.configDir, 0o500);
        try {
            expect(() => old.store.migrateToFirstDevice()).toThrow();
        } finally {
            fs.chmodSync(s.configDir, 0o700);
        }
        expect(old.store.deviceFor(a.secret)).not.toBeNull();
        expect(storeIn(s.configDir).store.devices()).toHaveLength(1);
    });
});
