import { execFileSync } from 'node:child_process';
import { X509Certificate, createHash, createPrivateKey } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
    AUTHORITY_VALID_DAYS,
    type MadeCertificate,
    MAX_VALID_DAYS,
    NOT_BEFORE_SKEW_MS,
    makeAuthority,
    signServerCertificate,
} from './certificate.js';

/* Not a budget: an RSA 2048 key takes from 50 ms to seconds on a loaded machine. */
const KEYGEN_TIMEOUT_MS = 60_000;

const NOW_MS = Date.UTC(2026, 11, 18, 12, 0, 0, 500);
/* the clock, to the second, less the hour a slow phone clock is given */
const NOT_BEFORE_MS = Date.UTC(2026, 11, 18, 11, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;
const AUTHORITY_NAME = 'GameSlate on chimeraos';
const NAMES = ['chimeraos.local', 'gameslate-chimeraos.local'];
const ADDRESSES = ['192.168.1.250', '127.0.0.1', 'fe80::1:2'];

const hasOpenssl = (() => {
    try {
        execFileSync('openssl', ['version'], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
})();

let authority: MadeCertificate;
let server: MadeCertificate;
let ca: X509Certificate;
let leaf: X509Certificate;

const serverRequest = (change: object = {}) => ({
    authority,
    dnsNames: NAMES,
    ipAddresses: ADDRESSES,
    validDays: MAX_VALID_DAYS,
    now: () => NOW_MS,
    ...change,
});

const spkiOf = (cert: X509Certificate) => cert.publicKey.export({ type: 'spki', format: 'der' });
const hexOf = (cert: X509Certificate) => cert.raw.toString('hex');
/* worked out here, not with the maker's keyIdOf: the first 20 bytes of the SHA-256 of the SPKI */
const keyIdHex = (cert: X509Certificate) =>
    createHash('sha256').update(spkiOf(cert)).digest().subarray(0, 20).toString('hex');

beforeAll(() => {
    authority = makeAuthority({ name: AUTHORITY_NAME, now: () => NOW_MS });
    server = signServerCertificate(serverRequest());
    ca = new X509Certificate(authority.certificatePem);
    leaf = new X509Certificate(server.certificatePem);
}, KEYGEN_TIMEOUT_MS);

describe('PAIRING-28: the certificate authority', () => {
    it('PAIRING-28: is self-signed under its name, with the key it hands back', () => {
        expect(ca.subject).toBe(`CN=${AUTHORITY_NAME}`);
        expect(ca.issuer).toBe(`CN=${AUTHORITY_NAME}`);
        expect(ca.verify(ca.publicKey)).toBe(true);
        expect(ca.checkIssued(ca)).toBe(true);
        expect(ca.checkPrivateKey(createPrivateKey(authority.privateKeyPem))).toBe(true);
        expect(ca.publicKey.asymmetricKeyDetails?.modulusLength).toBe(2048);
    });

    it('PAIRING-28: is a CA that signs only server certificates: CA true, path length 0, keyCertSign', () => {
        expect(ca.ca).toBe(true);
        /* basicConstraints (2.5.29.19), critical: SEQUENCE { TRUE, INTEGER 0 } */
        expect(hexOf(ca)).toContain('0603551d130101ff040830060101ff020100');
        /* keyUsage (2.5.29.15), critical, BIT STRING 02 04: keyCertSign alone */
        expect(hexOf(ca)).toContain('0603551d0f0101ff040403020204');
        /* no extended key usage, which would narrow what it may sign */
        expect(hexOf(ca)).not.toContain('0603551d25');
    });

    it("PAIRING-28: carries its key's identifier, the first 20 bytes of its key's SHA-256", () => {
        const ski = keyIdHex(ca);
        expect(ski).toHaveLength(40);
        /* subjectKeyIdentifier (2.5.29.14), not critical, OCTET STRING { OCTET STRING (20) } */
        expect(hexOf(ca)).toContain(`0603551d0e04160414${ski}`);
    });

    it('PAIRING-28: is valid from an hour before the clock, to the second, for 7300 days, with a random 16-byte serial', () => {
        expect(AUTHORITY_VALID_DAYS).toBe(7300);
        expect(ca.validFromDate.getTime()).toBe(NOT_BEFORE_MS);
        expect(ca.validToDate.getTime()).toBe(NOT_BEFORE_MS + AUTHORITY_VALID_DAYS * DAY_MS);
        expect(ca.serialNumber).toMatch(/^[4-7][0-9A-F]{31}$/);
        expect(ca.serialNumber).not.toBe(leaf.serialNumber);
    });

    it('PAIRING-28: gives its SHA-256 fingerprint in groups of four', () => {
        expect(authority.fingerprint).toMatch(/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/);
        expect(authority.fingerprint.replaceAll(' ', '')).toBe(
            ca.fingerprint256.replaceAll(':', ''),
        );
    });

    it.each([
        ['an empty name', ''],
        ['a name of 65 characters', 'a'.repeat(65)],
        ['a comma, which Node would escape', 'GameSlate, on pc'],
        ['an equals sign', 'CN=pc'],
        ['a leading space', ' GameSlate'],
        ['a trailing space', 'GameSlate '],
        ['a leading dot', '.GameSlate'],
        ['a leading hyphen', '-GameSlate'],
        ['a non-ASCII name', 'GameSlate on pé'],
    ])('PAIRING-28: refuses %s', (_label, name) => {
        expect(() => makeAuthority({ name, now: () => NOW_MS })).toThrow(/not a name an authority/);
    });

    it(
        'PAIRING-28: takes a name of exactly 64 characters, and signs under it',
        () => {
            const name = 'G'.repeat(64);
            const long = makeAuthority({ name, now: () => NOW_MS });
            expect(new X509Certificate(long.certificatePem).subject).toBe(`CN=${name}`);
            const signed = signServerCertificate(serverRequest({ authority: long, validDays: 1 }));
            expect(new X509Certificate(signed.certificatePem).issuer).toBe(`CN=${name}`);
        },
        KEYGEN_TIMEOUT_MS,
    );
});

describe('PAIRING-29: the server certificate', () => {
    it('PAIRING-29: is signed by the authority, with the key it hands back', () => {
        expect(leaf.verify(ca.publicKey)).toBe(true);
        expect(leaf.checkIssued(ca)).toBe(true);
        expect(leaf.verify(leaf.publicKey)).toBe(false);
        expect(leaf.issuer).toBe(`CN=${AUTHORITY_NAME}`);
        expect(leaf.subject).toBe('CN=chimeraos.local');
        expect(leaf.checkPrivateKey(createPrivateKey(server.privateKeyPem))).toBe(true);
        expect(leaf.publicKey.asymmetricKeyDetails?.modulusLength).toBe(2048);
        expect(server.privateKeyPem).not.toBe(authority.privateKeyPem);
    });

    it("PAIRING-29: names the authority's key identifier as its AKI, and its own as its SKI", () => {
        const authorityId = keyIdHex(ca);
        /* authorityKeyIdentifier (2.5.29.35): SEQUENCE { [0] keyIdentifier (20) } */
        expect(hexOf(leaf)).toContain(`0603551d23041830168014${authorityId}`);
        expect(hexOf(leaf)).toContain(`0603551d0e04160414${keyIdHex(leaf)}`);
    });

    it('PAIRING-29: is not a CA and serves TLS only', () => {
        expect(leaf.ca).toBe(false);
        expect(leaf.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']);
        /* basicConstraints, critical, an empty SEQUENCE: CA false */
        expect(hexOf(leaf)).toContain('0603551d130101ff04023000');
        /* keyUsage, critical, BIT STRING 05 A0: digitalSignature and keyEncipherment */
        expect(hexOf(leaf)).toContain('0603551d0f0101ff0404030205a0');
    });

    it('PAIRING-29: names every DNS name and address in its SAN', () => {
        expect(leaf.subjectAltName).toBe(
            'DNS:chimeraos.local, DNS:gameslate-chimeraos.local, ' +
                'IP Address:192.168.1.250, IP Address:127.0.0.1, IP Address:FE80:0:0:0:0:0:1:2',
        );
        for (const name of NAMES) expect(leaf.checkHost(name)).toBe(name);
        expect(leaf.checkIP('192.168.1.250')).toBe('192.168.1.250');
        expect(leaf.checkIP('fe80::1:2')).toBe('fe80::1:2');
        expect(leaf.checkHost('chimeraos-2.local')).toBeUndefined();
        expect(leaf.checkIP('192.168.1.251')).toBeUndefined();
    });

    it('PAIRING-29: is valid from an hour before the clock, to the second, for the days asked', () => {
        expect(leaf.validFromDate.getTime()).toBe(NOT_BEFORE_MS);
        expect(leaf.validToDate.getTime()).toBe(NOT_BEFORE_MS + MAX_VALID_DAYS * DAY_MS);
        expect(server.fingerprint.replaceAll(' ', '')).toBe(
            leaf.fingerprint256.replaceAll(':', ''),
        );
    });

    it(
        'PAIRING-29: a new one has a new random, positive, 16-byte serial and key, under the same authority',
        () => {
            expect(leaf.serialNumber).toMatch(/^[4-7][0-9A-F]{31}$/);
            const again = signServerCertificate(serverRequest({ ipAddresses: [], validDays: 1 }));
            const parsed = new X509Certificate(again.certificatePem);
            expect(parsed.serialNumber).not.toBe(leaf.serialNumber);
            expect(again.privateKeyPem).not.toBe(server.privateKeyPem);
            expect(parsed.checkIssued(ca)).toBe(true);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-29: takes an address in each private range',
        () => {
            const addresses = ['10.1.2.3', '172.31.255.254', '169.254.1.1', '::1', 'fd00::1'];
            const made = signServerCertificate(
                serverRequest({ ipAddresses: addresses, validDays: 1 }),
            );
            const parsed = new X509Certificate(made.certificatePem);
            for (const address of addresses) expect(parsed.checkIP(address)).toBe(address);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-29: takes a first name of exactly 64 characters as its common name',
        () => {
            const name = `${'a'.repeat(58)}.local`;
            const made = signServerCertificate(serverRequest({ dnsNames: [name], validDays: 1 }));
            expect(new X509Certificate(made.certificatePem).subject).toBe(`CN=${name}`);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-29: writes dates past 2049 as Node reads them back, and still chains',
        () => {
            const late = () => Date.UTC(2049, 6, 1);
            const lateAuthority = makeAuthority({ name: AUTHORITY_NAME, now: late });
            const made = signServerCertificate(
                serverRequest({ authority: lateAuthority, now: late }),
            );
            const parsed = new X509Certificate(made.certificatePem);
            expect(parsed.validToDate.getTime()).toBe(
                late() - NOT_BEFORE_SKEW_MS + MAX_VALID_DAYS * DAY_MS,
            );
            expect(parsed.checkIssued(new X509Certificate(lateAuthority.certificatePem))).toBe(
                true,
            );
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        "PAIRING-29: may end on its authority's last second, and refuses to outlast it",
        () => {
            /* a clock whose backdated start plus 30 days lands exactly on the authority's end */
            const endsWithIt = () => ca.validToDate.getTime() - 30 * DAY_MS + NOT_BEFORE_SKEW_MS;
            const withIt = signServerCertificate(serverRequest({ validDays: 30, now: endsWithIt }));
            expect(new X509Certificate(withIt.certificatePem).validToDate).toEqual(ca.validToDate);
            expect(() =>
                signServerCertificate(
                    serverRequest({ validDays: 30, now: () => endsWithIt() + 1000 }),
                ),
            ).toThrow(/can't outlast its authority/);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-29: refuses an authority that is not a CA, or a key that is not its own',
        () => {
            expect(() =>
                signServerCertificate(serverRequest({ authority: server, validDays: 1 })),
            ).toThrow(/not an authority GameSlate made/);
            expect(() =>
                signServerCertificate(
                    serverRequest({
                        authority: {
                            certificatePem: authority.certificatePem,
                            privateKeyPem: server.privateKeyPem,
                        },
                        validDays: 1,
                    }),
                ),
            ).toThrow(/private key does not match/);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it.each([
        ['no DNS name', { dnsNames: [] }, /at least one DNS name/],
        ['a bad second name', { dnsNames: ['pc.local', 'my pc.local'] }, /not a .local name/],
        ['a name outside .local', { dnsNames: ['bank.example'] }, /not a .local name/],
        ['an address as a name', { dnsNames: ['192.168.1.250'] }, /not a .local name/],
        ['a trailing hyphen', { dnsNames: ['pc-.local'] }, /not a .local name/],
        [
            'a name over 253 characters',
            { dnsNames: ['pc.local', `${'a.'.repeat(125)}local`] },
            /not a .local name/,
        ],
        ['an empty label', { dnsNames: ['pc..local'] }, /not a .local name/],
        [
            'a label over 63 characters',
            { dnsNames: ['pc.local', `${'a'.repeat(64)}.local`] },
            /not a .local name/,
        ],
        ['a name with a leading hyphen', { dnsNames: ['-pc.local'] }, /not a .local name/],
        ['a non-ASCII name', { dnsNames: ['pc-é.local'] }, /not a .local name/],
        ['a first name of 65 characters', { dnsNames: [`${'a'.repeat(59)}.local`] }, /over 64/],
        ['a bad address', { ipAddresses: ['192.168.1'] }, /not an IP address/],
        ['a public IPv4 address', { ipAddresses: ['8.8.8.8'] }, /not a private address/],
        ['one past 172.16/12', { ipAddresses: ['172.32.0.1'] }, /not a private address/],
        ['a public IPv6 address', { ipAddresses: ['2001:db8::1'] }, /not a private address/],
        ['a lifetime over 825 days', { validDays: 826 }, /1 to 825/],
        ['a lifetime of 0 days', { validDays: 0 }, /1 to 825/],
        ['a part day', { validDays: 1.5 }, /1 to 825/],
    ])('PAIRING-29: refuses %s', (_label, change, error) => {
        expect(() => signServerCertificate(serverRequest({ validDays: 30, ...change }))).toThrow(
            error,
        );
    });
});

describe('PAIRING-29: a TLS handshake trusting only the authority', () => {
    let tlsServer: tls.Server;
    let port: number;

    beforeAll(async () => {
        tlsServer = tls.createServer(
            { cert: server.certificatePem, key: server.privateKeyPem },
            socket => socket.end(),
        );
        tlsServer.on('tlsClientError', () => undefined);
        await new Promise<void>(resolve => tlsServer.listen(0, '127.0.0.1', resolve));
        port = (tlsServer.address() as AddressInfo).port;
    }, KEYGEN_TIMEOUT_MS);
    afterAll(() => new Promise(resolve => tlsServer.close(resolve)));

    /** Connects trusting only `trust`, and says how it went. */
    const handshake = (options: { servername?: string; trust?: string }) =>
        new Promise<string>(resolve => {
            const socket = tls.connect({
                host: '127.0.0.1',
                port,
                ca: options.trust ?? authority.certificatePem,
                ...(options.servername === undefined ? {} : { servername: options.servername }),
            });
            socket.once('secureConnect', () => {
                resolve(
                    socket.authorized
                        ? 'connected'
                        : `unauthorized: ${String(socket.authorizationError)}`,
                );
                socket.destroy();
            });
            socket.once('error', (e: NodeJS.ErrnoException) => resolve(e.code ?? e.message));
        });

    it(
        'PAIRING-29: connects by each of its names',
        async () => {
            for (const servername of NAMES)
                expect(await handshake({ servername })).toBe('connected');
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-29: connects by its address, with no name sent',
        async () => {
            expect(await handshake({})).toBe('connected');
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-29: refuses a name it does not hold',
        async () => {
            expect(await handshake({ servername: 'chimeraos-2.local' })).toBe(
                'ERR_TLS_CERT_ALTNAME_INVALID',
            );
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'PAIRING-29: refuses a client that trusts another authority',
        async () => {
            const other = makeAuthority({ name: AUTHORITY_NAME, now: () => NOW_MS });
            expect(await handshake({ servername: NAMES[0], trust: other.certificatePem })).toBe(
                'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
            );
        },
        KEYGEN_TIMEOUT_MS,
    );
});

describe.skipIf(!hasOpenssl)('openssl reads both', () => {
    let folder: string;
    const write = (name: string, pem: string) => {
        const file = path.join(folder, name);
        writeFileSync(file, pem);
        return file;
    };
    beforeAll(() => {
        folder = mkdtempSync(path.join(tmpdir(), 'gameslate-cert-'));
    });
    afterAll(() => rmSync(folder, { recursive: true, force: true }));

    it('PAIRING-29: verifies the server certificate against the authority alone', () => {
        const caFile = write('ca.pem', authority.certificatePem);
        const leafFile = write('leaf.pem', server.certificatePem);
        const out = execFileSync(
            'openssl',
            ['verify', '-x509_strict', '-purpose', 'sslserver', '-CAfile', caFile, leafFile],
            { encoding: 'utf8' },
        );
        expect(out).toBe(`${leafFile}: OK\n`);
    });

    it('PAIRING-28: shows the extensions with their criticality', () => {
        const text = (pem: string, name: string) =>
            execFileSync('openssl', ['x509', '-in', write(name, pem), '-text', '-noout'], {
                encoding: 'utf8',
            });
        const caText = text(authority.certificatePem, 'ca-text.pem');
        expect(caText).toMatch(/Signature Algorithm: sha256WithRSAEncryption/);
        expect(caText).toMatch(/X509v3 Basic Constraints: critical\s+CA:TRUE, pathlen:0\n/);
        expect(caText).toMatch(/X509v3 Key Usage: critical\s+Certificate Sign\n/);
        expect(caText).toMatch(/X509v3 Subject Key Identifier:/);
        const leafText = text(server.certificatePem, 'leaf-text.pem');
        expect(leafText).toMatch(/Signature Algorithm: sha256WithRSAEncryption/);
        expect(leafText).toMatch(/X509v3 Basic Constraints: critical\s+CA:FALSE/);
        expect(leafText).toMatch(
            /X509v3 Key Usage: critical\s+Digital Signature, Key Encipherment\n/,
        );
        expect(leafText).toMatch(/X509v3 Extended Key Usage:\s+TLS Web Server Authentication\n/);
        expect(leafText).toMatch(/X509v3 Authority Key Identifier:/);
    });

    it(
        'PAIRING-29: refuses a CA whose name is more than one common name',
        () => {
            const keyFile = path.join(folder, 'outside-key.pem');
            const certFile = path.join(folder, 'outside-ca.pem');
            execFileSync(
                'openssl',
                [
                    ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650'],
                    ...['-subj', '/CN=GameSlate/O=Elsewhere', '-keyout', keyFile, '-out', certFile],
                ],
                { stdio: 'ignore' },
            );
            const outside = {
                certificatePem: readFileSync(certFile, 'utf8'),
                privateKeyPem: readFileSync(keyFile, 'utf8'),
            };
            expect(new X509Certificate(outside.certificatePem).ca).toBe(true);
            expect(() =>
                signServerCertificate(serverRequest({ authority: outside, validDays: 1 })),
            ).toThrow(/not an authority GameSlate made/);
        },
        KEYGEN_TIMEOUT_MS,
    );
});
