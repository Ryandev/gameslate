import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CertificateStore, REMAKE_BEFORE_END_DAYS, authorityNameFor } from './certificate-store.js';
import { AUTHORITY_VALID_DAYS, MAX_VALID_DAYS, NOT_BEFORE_SKEW_MS } from './certificate.js';

/* Not a budget: RSA 2048 keys take from 50 ms to seconds on a loaded machine. */
const KEYGEN_TIMEOUT_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MADE_MS = Date.UTC(2026, 11, 18, 12, 0, 0);
/* when the server certificate made at MADE_MS ends */
const SERVER_ENDS_MS = MADE_MS - NOT_BEFORE_SKEW_MS + MAX_VALID_DAYS * DAY_MS;

const IDENTITY = {
    dnsNames: ['chimeraos.local', 'gameslate-chimeraos.local'],
    ipAddresses: ['192.168.1.250'],
};

const folders: string[] = [];
afterEach(() => {
    for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function storeAt(clock: { ms: number }, configDir?: string) {
    const dir = configDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gs-certs-'));
    if (configDir === undefined) folders.push(dir);
    const store = new CertificateStore({
        configDir: dir,
        systemHostname: 'chimeraos',
        now: () => clock.ms,
    });
    return { store, dir };
}

const serverOf = (store: CertificateStore) => new X509Certificate(store.serverCredentials().cert);
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, 'tls', name), 'utf8');

describe('GameSlate certificate store', () => {
    it(
        'PAIRING-02: keeps both keys readable only by the account (0600), and never answers them',
        () => {
            const { store, dir } = storeAt({ ms: MADE_MS });
            store.prepare(IDENTITY);
            for (const name of ['authority.key', 'server.key', 'authority.pem', 'server.pem']) {
                const mode = fs.statSync(path.join(dir, 'tls', name)).mode & 0o777;
                if (process.platform !== 'win32') expect(mode, name).toBe(0o600);
            }
            expect(read(dir, 'authority.key')).toContain('PRIVATE KEY');
            /* GameSlate's certificate as served (PAIRING-30) holds no key */
            expect(store.findAuthorityDer()?.toString('latin1')).not.toContain('PRIVATE KEY');
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-02: a key file made with a looser mode by someone else is written 0600 when remade',
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            fs.chmodSync(path.join(dir, 'tls', 'server.key'), 0o644);
            store.prepare({ ...IDENTITY, ipAddresses: ['192.168.1.251'] });
            const mode = fs.statSync(path.join(dir, 'tls', 'server.key')).mode & 0o777;
            if (process.platform !== 'win32') expect(mode).toBe(0o600);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-02: keeps the server certificate while the names, the address and its time hold',
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            expect(store.prepare(IDENTITY)).toBe('made');
            const first = read(dir, 'server.pem');
            clock.ms = SERVER_ENDS_MS - (REMAKE_BEFORE_END_DAYS + 1) * DAY_MS;
            expect(store.prepare(IDENTITY)).toBe('kept');
            /* and a GameSlate started again reads the same one */
            expect(storeAt(clock, dir).store.prepare(IDENTITY)).toBe('kept');
            expect(read(dir, 'server.pem')).toBe(first);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it.each([
        [
            'the published .local name changes',
            { dnsNames: ['chimeraos-2.local', 'gameslate-chimeraos.local'] },
        ],
        ['the address changes', { ipAddresses: ['192.168.1.251'] }],
        ['the address goes', { ipAddresses: [] }],
        ['a name is added', { dnsNames: [...IDENTITY.dnsNames, 'other.local'] }],
    ])(
        "PAIRING-02: remakes the server certificate, with a new key, when %s, and never GameSlate's",
        (_, change) => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            const authority = read(dir, 'authority.pem');
            const key = read(dir, 'server.key');
            const changed = { ...IDENTITY, ...change };
            expect(store.prepare(changed)).toBe('made');
            const server = serverOf(store);
            for (const name of changed.dnsNames) expect(server.checkHost(name)).toBe(name);
            for (const ip of changed.ipAddresses) expect(server.checkIP(ip)).toBe(ip);
            for (const ip of IDENTITY.ipAddresses.filter(a => !changed.ipAddresses.includes(a)))
                expect(server.checkIP(ip)).toBeUndefined();
            expect(read(dir, 'server.key')).not.toBe(key);
            expect(read(dir, 'authority.pem')).toBe(authority);
            expect(server.checkIssued(new X509Certificate(authority))).toBe(true);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-02: remakes the server certificate 30 days before it ends, on the clock it is given',
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            const authority = read(dir, 'authority.pem');
            clock.ms = SERVER_ENDS_MS - REMAKE_BEFORE_END_DAYS * DAY_MS + 1000;
            expect(store.prepare(IDENTITY)).toBe('made');
            expect(serverOf(store).validToDate.getTime()).toBeGreaterThan(SERVER_ENDS_MS);
            expect(read(dir, 'authority.pem')).toBe(authority);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        "PAIRING-02: a GameSlate's certificate it can't read stops the start, and is never remade quietly",
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            const authority = read(dir, 'authority.pem');
            fs.writeFileSync(path.join(dir, 'tls', 'authority.key'), 'not a key');
            expect(() => storeAt(clock, dir).store.prepare(IDENTITY)).toThrow(
                /GameSlate's certificate .* can't be read/,
            );
            fs.rmSync(path.join(dir, 'tls', 'authority.key'));
            expect(() => storeAt(clock, dir).store.prepare(IDENTITY)).toThrow(/half there/);
            expect(read(dir, 'authority.pem')).toBe(authority);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-02: a server certificate another authority signed is remade under this one',
        () => {
            const clock = { ms: MADE_MS };
            const mine = storeAt(clock);
            const other = storeAt(clock);
            mine.store.prepare(IDENTITY);
            other.store.prepare(IDENTITY);
            for (const name of ['server.pem', 'server.key'])
                fs.copyFileSync(
                    path.join(other.dir, 'tls', name),
                    path.join(mine.dir, 'tls', name),
                );
            const again = storeAt(clock, mine.dir).store;
            expect(again.prepare(IDENTITY)).toBe('made');
            expect(
                serverOf(again).checkIssued(new X509Certificate(read(mine.dir, 'authority.pem'))),
            ).toBe(true);
        },
        KEYGEN_TIMEOUT_MS,
    );
});

describe("GameSlate's certificate's name", () => {
    it.each([
        ['chimeraos', 'GameSlate on chimeraos 2026-12-18'],
        ['Ryan’s PC_2', 'GameSlate on Ryan-s PC-2 2026-12-18'],
        ['-.lead', 'GameSlate on lead 2026-12-18'],
        [
            'x'.repeat(80),
            `GameSlate on ${'x'.repeat(64 - 'GameSlate on  2026-12-18'.length)} 2026-12-18`,
        ],
        ['', 'GameSlate on this PC 2026-12-18'],
    ])('PAIRING-01: %j is named %j', (hostname, name) => {
        /* noon UTC: the same date from UTC-11 to UTC+11 */
        expect(authorityNameFor(hostname, MADE_MS)).toBe(name);
        expect(name.length).toBeLessThanOrEqual(64);
    });
});

describe("Remaking GameSlate's certificate (PAIRING-35)", () => {
    const tlsFiles = (dir: string) => fs.readdirSync(path.join(dir, 'tls')).sort();
    const FILES = ['authority.key', 'authority.pem', 'server.key', 'server.pem'];

    it(
        'PAIRING-35: a reset puts a new authority and a server certificate it signs over the old, and the old keys are gone',
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            const old = Object.fromEntries(FILES.map(f => [f, read(dir, f)]));
            const oldFingerprint = store.findAuthorityDer();
            clock.ms = MADE_MS + DAY_MS;
            const reset = store.resetAuthority(IDENTITY);
            expect(reset.replaced).toEqual({
                kind: 'named',
                name: 'GameSlate on chimeraos 2026-12-18',
            });
            expect(reset.made).toEqual(store.findAuthorityCheck());
            expect(reset.made.name).toBe('GameSlate on chimeraos 2026-12-19');
            /* every file new, and nothing else in the folder: no old key kept, no new one half
             * written */
            expect(tlsFiles(dir)).toEqual(FILES);
            for (const f of FILES) {
                expect(read(dir, f), f).not.toBe(old[f]);
                const mode = fs.statSync(path.join(dir, 'tls', f)).mode & 0o777;
                if (process.platform !== 'win32') expect(mode, f).toBe(0o600);
            }
            const authority = new X509Certificate(read(dir, 'authority.pem'));
            expect(authority.subject).toBe('CN=GameSlate on chimeraos 2026-12-19');
            expect(store.findAuthorityName()).toBe('GameSlate on chimeraos 2026-12-19');
            expect(store.findAuthorityDer()).not.toEqual(oldFingerprint);
            expect(store.findAuthorityDer()).toEqual(authority.raw);
            /* the server certificate in use is the new one, signed by the new authority */
            const server = serverOf(store);
            expect(store.serverCredentials().cert).toBe(read(dir, 'server.pem'));
            expect(server.checkIssued(authority) && server.verify(authority.publicKey)).toBe(true);
            for (const name of IDENTITY.dnsNames) expect(server.checkHost(name)).toBe(name);
            /* and a GameSlate started again keeps them */
            const again = storeAt(clock, dir).store;
            expect(again.prepare(IDENTITY)).toBe('kept');
            expect(again.findAuthorityDer()).toEqual(authority.raw);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-35: before https starts, a reset drops the old server certificate, and the next start signs one with the new authority',
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            const fresh = storeAt(clock, dir).store;
            expect(fresh.resetAuthority(null).replaced).toEqual({
                kind: 'named',
                name: 'GameSlate on chimeraos 2026-12-18',
            });
            expect(tlsFiles(dir)).toEqual(['authority.key', 'authority.pem']);
            expect(() => fresh.serverCredentials()).toThrow(/not made yet/);
            expect(fresh.prepare(IDENTITY)).toBe('made');
            expect(
                serverOf(fresh).checkIssued(new X509Certificate(read(dir, 'authority.pem'))),
            ).toBe(true);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        "PAIRING-35: a GameSlate's certificate that can't be read is replaced, with no name to remove it by",
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            fs.writeFileSync(path.join(dir, 'tls', 'authority.pem'), 'not a certificate');
            const fresh = storeAt(clock, dir).store;
            expect(() => fresh.prepare(IDENTITY)).toThrow(/can't be read/);
            expect(fresh.resetAuthority(IDENTITY).replaced).toEqual({
                kind: 'unreadable',
                why: expect.stringMatching(/./) as string,
            });
            expect(storeAt(clock, dir).store.prepare(IDENTITY)).toBe('kept');
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-35: a reset where there was no certificate says so',
        () => {
            const { store, dir } = storeAt({ ms: MADE_MS });
            expect(store.resetAuthority(null).replaced).toEqual({ kind: 'none' });
            expect(tlsFiles(dir)).toEqual(['authority.key', 'authority.pem']);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-35: a reset whose move over the old files fails says the folder is mixed and to reset again, and leaves no new key behind',
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            /* the last move can't land: a folder with something in it stands where it goes */
            fs.rmSync(path.join(dir, 'tls', 'server.pem'));
            fs.mkdirSync(path.join(dir, 'tls', 'server.pem', 'blocked'), { recursive: true });
            expect(() => store.resetAuthority(IDENTITY)).toThrow(
                /only partly replaced .*Run `gameslate certificate reset` again/,
            );
            expect(tlsFiles(dir).filter(f => f.endsWith('.new'))).toEqual([]);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-35: a reset that fails to write leaves the old certificates whole and no new key behind',
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            const old = Object.fromEntries(FILES.map(f => [f, read(dir, f)]));
            /* the last file's new copy can't be written: a folder stands in its place */
            fs.mkdirSync(path.join(dir, 'tls', 'server.pem.new', 'blocked'), { recursive: true });
            expect(() => store.resetAuthority(IDENTITY)).toThrow(
                /couldn't write its new certificate, so the old one stays/,
            );
            for (const f of FILES) expect(read(dir, f), f).toBe(old[f]);
            expect(tlsFiles(dir)).toEqual([...FILES, 'server.pem.new'].sort());
            expect(store.serverCredentials().cert).toBe(old['server.pem']);
        },
        KEYGEN_TIMEOUT_MS,
    );
});

describe("When GameSlate's certificate ends before a new server certificate would (PAIRING-35)", () => {
    /* when GameSlate's certificate made at MADE_MS ends */
    const AUTHORITY_ENDS_MS = MADE_MS - NOT_BEFORE_SKEW_MS + AUTHORITY_VALID_DAYS * DAY_MS;

    it(
        "PAIRING-35: says so, and signs the server certificate only up to GameSlate's certificate's end",
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            expect(store.findAuthorityCheck()?.endsEarly).toBe(false);
            /* the last moment a full-length server certificate still fits */
            clock.ms = AUTHORITY_ENDS_MS - MAX_VALID_DAYS * DAY_MS + NOT_BEFORE_SKEW_MS;
            expect(store.findAuthorityCheck()?.endsEarly).toBe(false);
            clock.ms += 1000;
            expect(store.findAuthorityCheck()?.endsEarly).toBe(true);
            /* 100 days left: a new name makes a new server certificate, cut to fit */
            clock.ms = AUTHORITY_ENDS_MS - 100 * DAY_MS;
            expect(store.prepare({ ...IDENTITY, ipAddresses: ['192.168.1.251'] })).toBe('made');
            const authority = new X509Certificate(read(dir, 'authority.pem'));
            const server = serverOf(store);
            expect(server.validToDate.getTime()).toBeLessThanOrEqual(AUTHORITY_ENDS_MS);
            expect(server.validToDate.getTime()).toBeGreaterThan(AUTHORITY_ENDS_MS - DAY_MS);
            expect(server.checkIssued(authority) && server.verify(authority.publicKey)).toBe(true);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        "PAIRING-35: a server certificate cut to GameSlate's certificate's end is kept, not remade every minute in its last 30 days",
        () => {
            const clock = { ms: MADE_MS };
            const { store, dir } = storeAt(clock);
            store.prepare(IDENTITY);
            clock.ms = AUTHORITY_ENDS_MS - 100 * DAY_MS;
            const moved = { ...IDENTITY, ipAddresses: ['192.168.1.251'] };
            expect(store.prepare(moved)).toBe('made');
            const cut = read(dir, 'server.pem');
            /* off the whole days too: a minute on, a new one would end a minute later */
            for (const daysLeft of [99, 20, 20 - 1 / (24 * 60), 1.5]) {
                clock.ms = AUTHORITY_ENDS_MS - daysLeft * DAY_MS;
                expect(store.prepare(moved), `${daysLeft} days left`).toBe('kept');
            }
            expect(read(dir, 'server.pem')).toBe(cut);
            /* once it has ended, it is never kept: the minute check fails, naming the command */
            clock.ms = serverOf(store).validToDate.getTime() + 1000;
            expect(() => store.prepare(moved)).toThrow(/`gameslate certificate reset`/);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-35: with less than a day left, a new server certificate is refused, naming the command that remakes the authority',
        () => {
            const clock = { ms: MADE_MS };
            const { store } = storeAt(clock);
            store.prepare(IDENTITY);
            clock.ms = AUTHORITY_ENDS_MS - DAY_MS / 2;
            expect(() => store.prepare({ ...IDENTITY, ipAddresses: ['192.168.1.251'] })).toThrow(
                /ends on \d{4}-\d{2}-\d{2}, too soon .*`gameslate certificate reset`/,
            );
        },
        KEYGEN_TIMEOUT_MS,
    );
});
