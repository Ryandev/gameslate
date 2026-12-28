import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    CODE_LIFETIME_MS,
    PairingStore,
    TYPED_WRONG_CAP,
    WRONG_CODE_WINDOW_MS,
    WRONG_CODES_ALLOWED,
} from './store.js';

/*
 * The typed code of Add a device (docs/specs/only-paired.md, PAIRING-75 to 77): eight digits, the
 * same 15 minutes as the link's code, and a cap on wrong tries kept apart from the per-address
 * limit. On clocks the test moves, as store.test.ts does.
 */

const IPAD =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const PHONE = '192.168.1.40';
const MINUTE_MS = 60_000;
const LINK_SHAPED_WRONG = 'A'.repeat(22);
const addressN = (n: number) => `192.168.1.${100 + n}`;

const folders: string[] = [];
afterEach(() => {
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function storeIn(random?: (size: number) => Buffer) {
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-typed-'));
    folders.push(configDir);
    const clock = { wall: Date.UTC(2026, 11, 28, 12), mono: 1_000 };
    const store = new PairingStore({
        configDir,
        now: () => clock.wall,
        monotonic: () => clock.mono,
        ...(random === undefined ? {} : { random }),
    });
    return { store, clock, configDir };
}

/* a typed code that is not the one made: its digits plus one */
const otherTyped = (shortCode: string) =>
    String((Number(shortCode.replace(' ', '')) + 1) % 100_000_000).padStart(8, '0');

describe('the typed code (PAIRING-75)', () => {
    it('PAIRING-75: a code lasts 15 minutes, both halves: 14 minutes works, 16 does not', () => {
        expect(CODE_LIFETIME_MS).toBe(15 * MINUTE_MS);
        for (const half of ['link', 'typed'] as const) {
            const early = storeIn();
            const a = early.store.addCode();
            early.clock.mono += 14 * MINUTE_MS;
            const typedOrLinkA = half === 'link' ? a.code : a.shortCode;
            expect(early.store.spendCode(typedOrLinkA, PHONE, IPAD).kind).toBe('paired');
            const late = storeIn();
            const b = late.store.addCode();
            late.clock.mono += 16 * MINUTE_MS;
            const typedOrLinkB = half === 'link' ? b.code : b.shortCode;
            expect(late.store.spendCode(typedOrLinkB, PHONE, IPAD)).toEqual({ kind: 'refused' });
        }
    });

    it('PAIRING-75: the short code is eight digits shown as 1234 5678, whatever is made', () => {
        const s = storeIn();
        for (let i = 0; i < 50; i++) expect(s.store.addCode().shortCode).toMatch(/^\d{4} \d{4}$/);
    });

    it('PAIRING-75: the typed code pairs a device once, with or without the space, and ends the link', () => {
        const s = storeIn();
        const made = s.store.addCode();
        expect(s.store.spendCode(made.shortCode, PHONE, IPAD).kind).toBe('paired');
        expect(s.store.spendCode(made.shortCode, PHONE, IPAD)).toEqual({ kind: 'refused' });
        expect(s.store.spendCode(made.code, PHONE, IPAD)).toEqual({ kind: 'refused' });
        expect(s.store.pendingCodes()).toEqual([]);
        const bare = s.store.addCode();
        expect(s.store.spendCode(bare.shortCode.replace(' ', ''), PHONE, IPAD).kind).toBe('paired');
        expect(s.store.devices()).toHaveLength(2);
    });

    it('PAIRING-75: the link pairs a device once and ends the typed code', () => {
        const s = storeIn();
        const made = s.store.addCode();
        expect(s.store.spendCode(made.code, PHONE, IPAD).kind).toBe('paired');
        expect(s.store.spendCode(made.shortCode, PHONE, IPAD)).toEqual({ kind: 'refused' });
        expect(s.store.pendingCodes()).toEqual([]);
    });

    it('PAIRING-75: cancelling a code ends its typed half too', () => {
        const s = storeIn();
        const made = s.store.addCode();
        s.store.cancelCode(made.id);
        expect(s.store.spendCode(made.shortCode, PHONE, IPAD)).toEqual({ kind: 'refused' });
    });

    it('PAIRING-75: a draw from the uneven top of 2^32 is made again, so no digits are likelier', () => {
        let draws = 0;
        const s = storeIn(size => {
            if (size !== 4) return Buffer.alloc(size, 7);
            draws++;
            return draws === 1
                ? Buffer.from([0xff, 0xff, 0xff, 0xff])
                : Buffer.from([0, 0, 0x04, 0xd2]);
        });
        expect(s.store.addCode().shortCode).toBe('0000 1234');
        expect(draws).toBe(2);
    });

    it('PAIRING-75: the digits are kept as digits: a code that starts with zeros is typed with them', () => {
        /* a random source whose four bytes make 00001234 */
        const s = storeIn(size =>
            size === 4 ? Buffer.from([0, 0, 0x04, 0xd2]) : Buffer.alloc(size, 7),
        );
        const made = s.store.addCode();
        expect(made.shortCode).toBe('0000 1234');
        expect(s.store.spendCode('1234', addressN(1), IPAD)).toEqual({ kind: 'refused' });
        expect(s.store.spendCode('0000 1234', addressN(2), IPAD).kind).toBe('paired');
    });
});

describe('guessing the typed code (PAIRING-77)', () => {
    it('PAIRING-77: the numbers that protect eight digits are 5 wrong typed tries, 5 wrong codes per address, 10 minutes', () => {
        expect(WRONG_CODES_ALLOWED).toBe(5);
        expect(TYPED_WRONG_CAP).toBe(5);
        expect(WRONG_CODE_WINDOW_MS).toBe(10 * MINUTE_MS);
    });

    it('PAIRING-77: a wrong typed code counts against every pending code, not the first only', () => {
        const s = storeIn();
        const first = s.store.addCode();
        const second = s.store.addCode();
        for (let n = 1; n <= TYPED_WRONG_CAP; n++)
            s.store.spendCode(otherTyped(second.shortCode), addressN(n), IPAD);
        expect(s.store.pendingCodes().map(p => p.typedUsedUp)).toEqual([true, true]);
        expect(s.store.spendCode(first.shortCode, addressN(9), IPAD)).toEqual({ kind: 'refused' });
        expect(s.store.spendCode(second.shortCode, addressN(9), IPAD)).toEqual({
            kind: 'refused',
        });
    });

    it('PAIRING-77: a right typed code whose typed half is used up is refused and spends no other code’s tries', () => {
        const s = storeIn();
        const old = s.store.addCode();
        for (let n = 1; n <= TYPED_WRONG_CAP; n++)
            s.store.spendCode(otherTyped(old.shortCode), addressN(n), IPAD);
        const fresh = s.store.addCode();
        /* an owner retyping the old code, from more addresses than the cap */
        for (let n = 11; n < 11 + TYPED_WRONG_CAP + 1; n++)
            expect(s.store.spendCode(old.shortCode, addressN(n), IPAD)).toEqual({
                kind: 'refused',
            });
        expect(s.store.pendingCodes().map(p => p.typedUsedUp)).toEqual([true, false]);
        expect(s.store.spendCode(fresh.shortCode, addressN(30), IPAD).kind).toBe('paired');
    });

    it('PAIRING-77 (a) the cap on its own: five wrong typed codes from five addresses end the typed half, the link still pairs, a sixth right typed code is refused', () => {
        const s = storeIn();
        const made = s.store.addCode();
        for (let n = 1; n <= WRONG_CODES_ALLOWED; n++)
            expect(s.store.spendCode(otherTyped(made.shortCode), addressN(n), IPAD)).toEqual({
                kind: 'refused',
            });
        expect(s.store.pendingCodes()).toEqual([
            { id: made.id, expiresInMs: expect.any(Number), typedUsedUp: true },
        ]);
        /* a sixth address, never slowed: the cap alone refuses the right typed code */
        expect(s.store.spendCode(made.shortCode, addressN(6), IPAD)).toEqual({ kind: 'refused' });
        expect(s.store.spendCode(made.code, addressN(7), IPAD).kind).toBe('paired');
    });

    it('PAIRING-77 (a) one fewer wrong typed code, and the right one still pairs', () => {
        const s = storeIn();
        const made = s.store.addCode();
        for (let n = 1; n < WRONG_CODES_ALLOWED; n++)
            s.store.spendCode(otherTyped(made.shortCode), addressN(n), IPAD);
        expect(s.store.spendCode(made.shortCode, addressN(9), IPAD).kind).toBe('paired');
    });

    it('PAIRING-77 (a) the cap belongs to the code that waited: a new code has its typed half whole', () => {
        const s = storeIn();
        const old = s.store.addCode();
        for (let n = 1; n <= WRONG_CODES_ALLOWED; n++)
            s.store.spendCode(otherTyped(old.shortCode), addressN(n), IPAD);
        const fresh = s.store.addCode();
        expect(s.store.spendCode(fresh.shortCode, addressN(8), IPAD).kind).toBe('paired');
    });

    it('PAIRING-77 (b) the address limit on its own: the sixth wrong code from one address is slowed, the window ends it, and a new code made after the five is still refused to that address', () => {
        const s = storeIn();
        const first = s.store.addCode();
        for (let i = 0; i < WRONG_CODES_ALLOWED; i++)
            expect(s.store.spendCode(LINK_SHAPED_WRONG, PHONE, IPAD)).toEqual({ kind: 'refused' });
        /* made after the five: the address that guessed cannot spend either half of it */
        const later = s.store.addCode();
        for (const secret of [later.code, later.shortCode, first.code])
            expect(s.store.spendCode(secret, PHONE, IPAD)).toEqual({
                kind: 'slowed',
                retryInMs: WRONG_CODE_WINDOW_MS,
            });
        /* another address is not slowed */
        expect(s.store.spendCode(later.shortCode, addressN(1), IPAD).kind).toBe('paired');
        s.clock.mono += WRONG_CODE_WINDOW_MS;
        const after = s.store.addCode();
        expect(s.store.spendCode(after.shortCode, PHONE, IPAD).kind).toBe('paired');
    });

    it('PAIRING-77 (b) typed and linked wrong codes count in one address tally', () => {
        const s = storeIn();
        const made = s.store.addCode();
        const wrongTyped = otherTyped(made.shortCode);
        for (const wrong of [LINK_SHAPED_WRONG, wrongTyped, LINK_SHAPED_WRONG, wrongTyped])
            s.store.spendCode(wrong, PHONE, IPAD);
        s.store.spendCode(LINK_SHAPED_WRONG, PHONE, IPAD);
        expect(s.store.spendCode(made.code, PHONE, IPAD).kind).toBe('slowed');
    });

    it('PAIRING-77 (c) a try refused with 429, and a wrong code of the link’s shape, leave the cap’s count where it was', () => {
        const s = storeIn();
        const made = s.store.addCode();
        /* five link-shaped wrong codes slow PHONE and count nothing towards the cap */
        for (let i = 0; i < WRONG_CODES_ALLOWED; i++)
            s.store.spendCode(LINK_SHAPED_WRONG, PHONE, IPAD);
        for (let i = 0; i < 3; i++)
            expect(s.store.spendCode(otherTyped(made.shortCode), PHONE, IPAD).kind).toBe('slowed');
        /* link-shaped wrong codes from other addresses count nothing either */
        for (let n = 1; n <= WRONG_CODES_ALLOWED; n++)
            s.store.spendCode(LINK_SHAPED_WRONG, addressN(n), IPAD);
        expect(s.store.pendingCodes()).toEqual([
            { id: made.id, expiresInMs: expect.any(Number), typedUsedUp: false },
        ]);
        /* four wrong typed codes that did count are still under the cap of five */
        for (let n = 11; n < 11 + WRONG_CODES_ALLOWED - 1; n++)
            s.store.spendCode(otherTyped(made.shortCode), addressN(n), IPAD);
        expect(s.store.spendCode(made.shortCode, addressN(20), IPAD).kind).toBe('paired');
    });

    it('PAIRING-76: nothing of the typed code is in the paired devices file', () => {
        const s = storeIn();
        const made = s.store.addCode();
        s.store.spendCode(made.shortCode, PHONE, IPAD);
        const file = fs.readFileSync(path.join(s.configDir, 'pairing.json'), 'utf8');
        expect(file).not.toContain(made.shortCode);
        expect(file).not.toContain(made.shortCode.replace(' ', ''));
    });
});
