import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_LIFETIME_MS, PairingStore } from './store.js';

/* PAIRING-79: the PC moves the primary device to another paired device, in one write. */

const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const folders: string[] = [];
afterEach(() => {
    for (const dir of folders.splice(0)) {
        fs.chmodSync(dir, 0o700);
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

function storeIn() {
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-main-'));
    folders.push(configDir);
    const store = new PairingStore({
        configDir,
        now: () => Date.UTC(2026, 11, 28, 21),
        monotonic: () => 1_000,
    });
    return { store, configDir };
}

/** A paired device, by a code. */
function pair(store: PairingStore, address: string): string {
    const outcome = store.spendCode(store.addCode().code, address, IPAD);
    if (outcome.kind !== 'paired') throw new Error(`the code didn't pair: ${outcome.kind}`);
    return outcome.device.id;
}

const fileOf = (configDir: string) =>
    JSON.parse(fs.readFileSync(path.join(configDir, 'pairing.json'), 'utf8')) as {
        primary?: { kind: string; id?: string };
    };

/** A store whose primary device is the first of two paired devices. */
function twoDevices() {
    const s = storeIn();
    const first = s.store.claimForDevice(IPAD, null);
    if (first.kind !== 'claimed' || first.device === null) throw new Error('no claim');
    const second = pair(s.store, '192.168.1.41');
    return { ...s, first: first.device.id, second };
}

describe('Make primary (PAIRING-79)', () => {
    it('PAIRING-79: the chosen device becomes the primary device in one write, and the old one stays paired without it', () => {
        const s = twoDevices();
        expect(s.store.makeMain(s.second)).toEqual({
            kind: 'made',
            before: { kind: 'device', id: s.first },
        });
        expect(fileOf(s.configDir).primary).toMatchObject({ kind: 'device', id: s.second });
        expect(s.store.main()).toEqual({ kind: 'device', id: s.second });
        expect(s.store.devices().map(d => [d.id, d.main])).toEqual(
            expect.arrayContaining([
                [s.first, false],
                [s.second, true],
            ]),
        );
        expect(
            new PairingStore({ configDir: s.configDir, now: () => 0, monotonic: () => 0 }).main(),
        ).toEqual({
            kind: 'device',
            id: s.second,
        });
    });

    it('PAIRING-79: the move is exactly one write of pairing.json, whatever is pending', () => {
        const s = twoDevices();
        s.store.addCode();
        const writes = vi.spyOn(fs, 'writeFileSync');
        try {
            s.store.makeMain(s.second);
            expect(
                writes.mock.calls.filter(([file]) => String(file).includes('pairing.json')),
            ).toHaveLength(1);
        } finally {
            writes.mockRestore();
        }
    });

    it('PAIRING-79: the same write cancels every pending code, in the file too', () => {
        const s = twoDevices();
        const { code } = s.store.addCode();
        s.store.addCode();
        expect(s.store.pendingCodes()).toHaveLength(2);
        s.store.makeMain(s.second);
        expect(s.store.pendingCodes()).toEqual([]);
        expect(s.store.spendCode(code, '192.168.1.50', IPAD)).toEqual({ kind: 'refused' });
    });

    it('PAIRING-79: a write that fails changes nothing: the old primary device and the pending codes stay', () => {
        const s = twoDevices();
        s.store.addCode();
        fs.chmodSync(s.configDir, 0o500);
        expect(() => s.store.makeMain(s.second)).toThrow();
        fs.chmodSync(s.configDir, 0o700);
        expect(s.store.main()).toEqual({ kind: 'device', id: s.first });
        expect(s.store.pendingCodes()).toHaveLength(1);
        expect(fileOf(s.configDir).primary).toMatchObject({ id: s.first });
    });

    it('PAIRING-79: an id that is not paired is refused, and nothing changes', () => {
        const s = twoDevices();
        s.store.addCode();
        expect(s.store.makeMain('0123456789abcdef')).toEqual({ kind: 'not-paired' });
        s.store.remove(s.second);
        expect(s.store.makeMain(s.second)).toEqual({ kind: 'not-paired' });
        expect(s.store.main()).toEqual({ kind: 'device', id: s.first });
        expect(s.store.pendingCodes()).toHaveLength(1);
    });

    it('PAIRING-79: the device that already is the primary device is told so, and nothing is written', () => {
        const s = twoDevices();
        s.store.addCode();
        expect(s.store.makeMain(s.first)).toEqual({ kind: 'already' });
        expect(s.store.pendingCodes()).toHaveLength(1);
    });

    it("PAIRING-79: with the PC's own browser as the primary device, the chosen device takes over and the PC still manages", () => {
        const s = storeIn();
        s.store.claimForPc();
        const id = pair(s.store, '192.168.1.41');
        expect(s.store.makeMain(id)).toEqual({ kind: 'made', before: { kind: 'pc' } });
        expect(s.store.main()).toEqual({ kind: 'device', id });
    });

    it('PAIRING-110: an old primary device unseen for over 400 days stays paired after the move, in the file too, and a later read does not write', () => {
        const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-main-'));
        folders.push(configDir);
        const clock = { wall: Date.UTC(2026, 11, 28, 21) };
        const store = new PairingStore({
            configDir,
            now: () => clock.wall,
            monotonic: () => 1_000,
        });
        const first = store.claimForDevice(IPAD, null);
        if (first.kind !== 'claimed' || first.device === null) throw new Error('no claim');
        clock.wall += DEVICE_LIFETIME_MS + 1;
        const second = pair(store, '192.168.1.41');
        expect(store.makeMain(second).kind).toBe('made');
        expect(store.devices().map(d => d.id)).toContain(first.device.id);
        /* the move is the only write: the answer's list read must not make a second one, which
         * could fail after the move was saved */
        fs.chmodSync(configDir, 0o500);
        expect(() => store.devices()).not.toThrow();
        fs.chmodSync(configDir, 0o700);
        const saved = JSON.parse(fs.readFileSync(path.join(configDir, 'pairing.json'), 'utf8')) as {
            devices: { id: string }[];
        };
        expect(saved.devices.map(d => d.id)).toContain(first.device.id);
    });

    it('PAIRING-79: with no primary device yet, the chosen device takes the claim', () => {
        const s = storeIn();
        const id = pair(s.store, '192.168.1.41');
        expect(s.store.main()).toEqual({ kind: 'none' });
        expect(s.store.makeMain(id)).toEqual({ kind: 'made', before: { kind: 'none' } });
        expect(s.store.main()).toEqual({ kind: 'device', id });
        expect(s.store.claimForPc()).toEqual({ kind: 'taken' });
    });
});
