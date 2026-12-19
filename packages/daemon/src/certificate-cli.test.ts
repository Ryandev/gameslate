import { describe, expect, it, vi } from 'vitest';
import { runCertificate, type CertificateCliIo } from './certificate-cli.js';
import type { CertificateReset } from './tls/certificate-reset.js';

/* `gameslate certificate reset` against a stand-in for the running GameSlate (PAIRING-35). */

const FINGERPRINT =
    'AAAA BBBB CCCC DDDD EEEE FFFF 0000 1111 2222 3333 4444 5555 6666 7777 8888 9999';
const MADE: CertificateReset = {
    made: {
        name: 'GameSlate on chimeraos 2026-12-19',
        fingerprint: FINGERPRINT,
        validUntil: '2046-12-14',
        endsEarly: false,
    },
    replaced: { kind: 'named', name: 'GameSlate on chimeraos 2026-12-18' },
    landing: 'http://chimeraos.local:4310/',
};

function io(answer: { status: number; body: unknown } | null, typed = '') {
    const lines: string[] = [];
    const asked: string[] = [];
    const fetch = vi.fn((_url: URL | string, _init?: RequestInit) =>
        answer === null
            ? Promise.reject(new Error('connect ECONNREFUSED'))
            : Promise.resolve(new Response(JSON.stringify(answer.body), { status: answer.status })),
    );
    const deps: CertificateCliIo = {
        fetch: fetch as unknown as typeof globalThis.fetch,
        ask: q => {
            asked.push(q);
            return Promise.resolve(typed);
        },
        say: line => lines.push(line),
    };
    return { deps, lines, asked, fetch };
}

describe('gameslate certificate reset', () => {
    it('PAIRING-35: asks y/N first, and anything but yes sends nothing', async () => {
        for (const typed of ['', 'n', 'no', 'maybe']) {
            const t = io({ status: 200, body: MADE }, typed);
            expect(await runCertificate(['reset'], 4310, t.deps)).toBe(1);
            expect(t.asked).toEqual([
                "Make a new GameSlate's certificate? Every device will warn about GameSlate until it installs the new one. [y/N] ",
            ]);
            expect(t.fetch).not.toHaveBeenCalled();
            expect(t.lines).toEqual(['Nothing changed.']);
        }
    });

    it.each([['y'], ['Yes'], [' YES ']])(
        "PAIRING-35: %j asks the running GameSlate through this computer's loopback",
        async typed => {
            const t = io({ status: 200, body: MADE }, typed);
            expect(await runCertificate(['reset'], 4310, t.deps)).toBe(0);
            expect(t.fetch).toHaveBeenCalledTimes(1);
            const [url, init] = t.fetch.mock.calls[0] ?? [];
            expect(String(url)).toBe('http://localhost:4310/api/certificate/reset');
            expect(init?.method).toBe('POST');
            expect(init?.body).toBe('{}');
        },
    );

    it('PAIRING-35: --yes asks nothing, and says what each device must do', async () => {
        const t = io({ status: 200, body: MADE });
        expect(await runCertificate(['reset', '--yes'], 4310, t.deps)).toBe(0);
        expect(t.asked).toEqual([]);
        expect(t.lines).toEqual([
            `Made a new GameSlate's certificate, "GameSlate on chimeraos 2026-12-19", and deleted the old one's key from GameSlate's settings folder.`,
            `  GameSlate's certificate: SHA-256 ${FINGERPRINT}, valid until 2046-12-14`,
            'Every phone, tablet and computer will warn about GameSlate until it installs the new certificate: open http://chimeraos.local:4310/ on it and follow the steps.',
            'Then remove "GameSlate on chimeraos 2026-12-18" from each device: until it\'s removed, that device trusts anything signed with the old key.',
            '  iPhone and iPad: Settings → General → VPN & Device Management, tap "GameSlate on chimeraos 2026-12-18", then Remove Profile.',
            '  Android, Windows and macOS: remove "GameSlate on chimeraos 2026-12-18" from the certificates you trusted it in.',
        ]);
    });

    it('PAIRING-35: with the switch off and an old certificate it could not read, it still says what to do, and why', async () => {
        const t = io({
            status: 200,
            body: { ...MADE, landing: null, replaced: { kind: 'unreadable', why: 'bad PEM' } },
        });
        expect(await runCertificate(['reset', '--yes'], 4310, t.deps)).toBe(0);
        const said = t.lines.join('\n');
        expect(said).toContain(
            'until it installs the new certificate from GameSlate’s link (Settings → Share with another device, on this PC).',
        );
        expect(said).toContain("  The old certificate's file couldn't be read: bad PEM");
        expect(said).toContain('Then remove the old GameSlate certificate from each device:');
        expect(said).not.toContain('same name');
    });

    it("PAIRING-35: a new certificate with the old one's name says how to tell them apart", async () => {
        const same = io({
            status: 200,
            body: { ...MADE, replaced: { kind: 'named', name: MADE.made.name } },
        });
        await runCertificate(['reset', '--yes'], 4310, same.deps);
        expect(same.lines.at(-1)).toBe(
            '  The new certificate has the same name: remove the one whose SHA-256 differs from the one above.',
        );
    });

    it('PAIRING-35: where there was no certificate, it deletes nothing and asks no device to remove one', async () => {
        const t = io({ status: 200, body: { ...MADE, replaced: { kind: 'none' } } });
        expect(await runCertificate(['reset', '--yes'], 4310, t.deps)).toBe(0);
        expect(t.lines[0]).toBe(
            `Made GameSlate's certificate, "GameSlate on chimeraos 2026-12-19". There was none before, so no device has an old one to remove.`,
        );
        expect(t.lines.join('\n')).not.toMatch(/deleted|Remove Profile/);
    });

    it("says GameSlate's own refusal, or that nothing answered, and exits 1", async () => {
        const refused = io({
            status: 403,
            body: { error: 'Only GameSlate on the PC itself can do this.' },
        });
        expect(await runCertificate(['reset', '--yes'], 4310, refused.deps)).toBe(1);
        expect(refused.lines).toEqual(['Only GameSlate on the PC itself can do this.']);
        const down = io(null);
        expect(await runCertificate(['reset', '--yes'], 4310, down.deps)).toBe(1);
        expect(down.lines[0]).toMatch(/didn't answer on this computer's port 4310/);
    });

    it("an answer from another version isn't printed as a failure or a guess: the reset may have happened", async () => {
        const { endsEarly: _older, ...olderMade } = MADE.made;
        const t = io({ status: 200, body: { ...MADE, made: olderMade } });
        expect(await runCertificate(['reset', '--yes'], 4310, t.deps)).toBe(1);
        expect(t.lines).toEqual([
            'GameSlate answered on port 4310, but not in a form this version reads: it may have made a new certificate. `gameslate status` shows the one in use.',
        ]);
    });

    it.each([[[]], [['reset', '--force']], [['remake']]])(
        '%j prints the usage and exits 2',
        async args => {
            const t = io({ status: 200, body: MADE });
            expect(await runCertificate(args, 4310, t.deps)).toBe(2);
            expect(t.lines[0]).toMatch(/^Usage: gameslate certificate reset \[--yes\]/);
            expect(t.fetch).not.toHaveBeenCalled();
        },
    );
});
