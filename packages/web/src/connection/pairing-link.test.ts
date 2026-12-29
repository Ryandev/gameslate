import { describe, expect, it, vi } from 'vitest';
import {
    CODE_REFUSED_WORDS,
    LINK_REFUSED_WORDS,
    codeDigits,
    spendPairingCode,
    takePairingCode,
} from './pairing-link.js';

const REFUSED = CODE_REFUSED_WORDS;

const at = (hash: string) => ({ hash, pathname: '/', search: '?r=1' });

describe('takePairingCode', () => {
    it("PAIRING-12: takes the code out of the address bar at once, keeping the page's path", () => {
        const hist = { replaceState: vi.fn() };
        expect(takePairingCode(at('#pair=AAAA'), hist)).toBe('AAAA');
        expect(hist.replaceState).toHaveBeenCalledWith(null, '', '/?r=1');
    });

    it('leaves an address with no code alone', () => {
        const hist = { replaceState: vi.fn() };
        expect(takePairingCode(at('#carry=x'), hist)).toBeNull();
        expect(takePairingCode(at(''), hist)).toBeNull();
        expect(hist.replaceState).not.toHaveBeenCalled();
    });
});

describe('codeDigits', () => {
    it.each([
        ['4071 8263', '40718263'],
        ['4071-8263 99', '40718263'],
        ['٤٠٧١ ٨٢٦٣', '40718263'],
        ['۴۰۷۱۸۲۶۳', '40718263'],
        ['４０７１８２６３', '40718263'],
        ['𝟜𝟘𝟟𝟙', '4071'],
        ['a½²', ''],
        ['', ''],
    ])('PAIRING-131: "%s" is %s', (typed, digits) => {
        expect(codeDigits(typed)).toBe(digits);
    });
});

describe('spendPairingCode', () => {
    const answer = (status: number, body: unknown) =>
        vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

    it('PAIRING-12: sends the code in the body of a POST to its own origin, never in the URL', async () => {
        const send = answer(200, { asker: 'paired', name: 'iPad · Safari', hasMain: true });
        expect(await spendPairingCode('AAAA', send)).toEqual({
            kind: 'paired',
            name: 'iPad · Safari',
        });
        const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('/api/pairing/pair');
        expect(init.method).toBe('POST');
        expect(init.body).toBe(JSON.stringify({ code: 'AAAA', touch: false }));
    });

    it.each([
        [0, false],
        [1, false],
        [5, true],
    ])(
        'PAIRING-124: %s touch points post touch: %s, a boolean, beside the code only',
        async (points, touch) => {
            vi.stubGlobal('navigator', { ...navigator, maxTouchPoints: points });
            const send = answer(200, { asker: 'paired', name: 'iPad · Safari', hasMain: true });
            await spendPairingCode('AAAA', send);
            const [, init] = send.mock.calls[0] as unknown as [string, RequestInit];
            expect(init.body).toBe(JSON.stringify({ code: 'AAAA', touch }));
            vi.unstubAllGlobals();
        },
    );

    it("PAIRING-11: a spent or expired code says the PC's words", async () => {
        const send = answer(403, { error: REFUSED });
        expect(await spendPairingCode('AAAA', send)).toEqual({ kind: 'refused', reason: REFUSED });
    });

    it('PAIRING-133: a link’s refused code says to get a new one, a typed one says to check the digits, any other reason is relayed', async () => {
        const send = answer(403, { error: CODE_REFUSED_WORDS });
        expect(await spendPairingCode('AAAA', send, true)).toEqual({
            kind: 'refused',
            reason: LINK_REFUSED_WORDS,
        });
        expect(await spendPairingCode('12345678', send, false)).toEqual({
            kind: 'refused',
            reason: CODE_REFUSED_WORDS,
        });
        const slow = answer(429, {
            error: 'Too many wrong pairing codes from this device: try again in 4 minutes.',
        });
        expect(await spendPairingCode('AAAA', slow, true)).toEqual({
            kind: 'refused',
            reason: 'Too many wrong pairing codes from this device: try again in 4 minutes.',
        });
    });

    it('says what went wrong when the PC can’t be reached, or answers without words', async () => {
        const down = vi.fn(() => Promise.reject(new Error('Failed to fetch')));
        expect(await spendPairingCode('AAAA', down)).toEqual({
            kind: 'unreached',
            reason: "The PC couldn't be reached: Failed to fetch",
        });
        expect(await spendPairingCode('AAAA', answer(429, null))).toEqual({
            kind: 'refused',
            reason: 'The PC answered 429.',
        });
    });
});
