import { describe, expect, it, vi } from 'vitest';
import type { NetworkAccessResponse, PairingView } from '@gameslate/sdk';
import { runStatus, unreadable } from './status.js';

/* `gameslate status` against a stand-in for the running GameSlate (PAIRING-20). */

const FINGERPRINT =
    'AAAA BBBB CCCC DDDD EEEE FFFF 0000 1111 2222 3333 4444 5555 6666 7777 8888 9999';
const ON: NetworkAccessResponse = {
    lan: true,
    link: 'http://chimeraos.local:4310/',
    addressLink: null,
    secureLink: 'https://chimeraos.local:4310/',
    authority: { fingerprint: FINGERPRINT, validUntil: '2046-12-13', endsEarly: false },
    checkProblem: null,
    fixed: true,
    pcOs: 'other',
    here: true,
    problem: null,
};
const PC: PairingView = { asker: 'pc', devices: [], pending: [], main: 'none' };

function io(answers: Record<string, { status: number; body: unknown }>) {
    const lines: string[] = [];
    const fetch = vi.fn((url: URL | string) => {
        const answer = answers[new URL(url).pathname];
        if (answer === undefined) return Promise.reject(new Error('connect ECONNREFUSED'));
        return Promise.resolve(
            new Response(JSON.stringify(answer.body), { status: answer.status }),
        );
    });
    return {
        deps: {
            fetch: fetch as unknown as typeof globalThis.fetch,
            say: (l: string) => void lines.push(l),
        },
        lines,
        fetch,
    };
}

describe('gameslate status', () => {
    it('PAIRING-20: asks the running GameSlate through loopback, and prints where it stands', async () => {
        const t = io({
            '/api/network': { status: 200, body: ON },
            '/api/pairing': { status: 200, body: PC },
        });
        expect(await runStatus(4310, t.deps)).toBe(0);
        expect(t.fetch.mock.calls.map(c => String(c[0]))).toEqual([
            'http://localhost:4310/api/network',
            'http://localhost:4310/api/pairing',
        ]);
        expect(t.lines[0]).toBe('GameSlate links:');
        expect(t.lines).toContain('  The secure app: https://chimeraos.local:4310/');
        expect(t.lines).toContain(
            `  GameSlate's certificate: SHA-256 ${FINGERPRINT}, valid until 2046-12-13`,
        );
        expect(t.lines).toContain('  0 paired, 0 pairing codes waiting.');
        /* PAIRING-64 */
        expect(t.lines).toContain(
            '  No primary device yet: the first device to open GameSlate becomes it. Open http://localhost:4310/.',
        );
    });

    it("NETWORK-12, PAIRING-20: while other devices can't connect, this computer's link and where the switch is", async () => {
        const off: NetworkAccessResponse = {
            lan: false,
            link: null,
            fixed: false,
            pcOs: 'other',
            here: true,
            problem: null,
        };
        const t = io({
            '/api/network': { status: 200, body: off },
            '/api/pairing': { status: 200, body: PC },
        });
        expect(await runStatus(4310, t.deps)).toBe(0);
        expect(t.lines).toContain('  Open on this computer: http://localhost:4310/');
        expect(t.lines.join('\n')).not.toContain('SHA-256');
    });

    it('PAIRING-20: says when no GameSlate is running here, and exits 1', async () => {
        const t = io({});
        expect(await runStatus(4310, t.deps)).toBe(1);
        expect(t.lines).toEqual([
            "GameSlate isn't running on this computer: nothing answered on port 4310.",
        ]);
    });

    it("PAIRING-20: says GameSlate's own refusal, or an answer it can't read, and exits 1", async () => {
        const refused = io({ '/api/network': { status: 403, body: { error: 'cross-origin' } } });
        expect(await runStatus(4310, refused.deps)).toBe(1);
        expect(refused.lines).toEqual(['cross-origin']);
        const odd = io({
            '/api/network': { status: 200, body: { lan: 'yes' } },
            '/api/pairing': { status: 200, body: PC },
        });
        expect(await runStatus(4310, odd.deps)).toBe(1);
        expect(odd.lines).toEqual([unreadable(4310)]);
        expect(unreadable(4310)).toBe(
            'GameSlate answered on port 4310, but not in a form this version reads.',
        );
    });

    it('PAIRING-20: an answer the PC gave as to another device prints no links', async () => {
        const t = io({
            '/api/network': { status: 200, body: { ...ON, here: false, authority: null } },
            '/api/pairing': { status: 200, body: { asker: 'unpaired', hasMain: true } },
        });
        expect(await runStatus(4310, t.deps)).toBe(1);
        expect(t.lines).toEqual(['GameSlate didn’t take this as the PC itself.']);
    });
});
