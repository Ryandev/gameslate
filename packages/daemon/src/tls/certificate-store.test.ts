import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CertificateStore, REMAKE_BEFORE_END_DAYS, authorityNameFor } from './certificate-store.js';
import { MAX_VALID_DAYS, NOT_BEFORE_SKEW_MS } from './certificate.js';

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
        ['x'.repeat(80), `GameSlate on ${'x'.repeat(40)} 2026-12-18`],
        ['', 'GameSlate on this PC 2026-12-18'],
    ])('PAIRING-01: %j is named %j', (hostname, name) => {
        /* noon UTC: the same date from UTC-11 to UTC+11 */
        expect(authorityNameFor(hostname, MADE_MS)).toBe(name);
        expect(name.length).toBeLessThanOrEqual(64);
    });
});
