import { execFileSync } from 'node:child_process';
import { X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { beforeAll, describe, expect, it } from 'vitest';
import {
    type MadeCertificate,
    MAX_VALID_DAYS,
    makeCertificate,
    NOT_BEFORE_SKEW_MS,
} from './certificate.js';

/* Not a budget: an RSA 2048 key takes from 50 ms to seconds on a loaded machine. */
const KEYGEN_TIMEOUT_MS = 60_000;

const NOW_MS = Date.UTC(2026, 11, 18, 12, 0, 0, 500);
/* the clock, to the second, less the hour a slow phone clock is given */
const NOT_BEFORE_MS = Date.UTC(2026, 11, 18, 11, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;
const NAMES = ['chimeraos.local', 'gameslate-chimeraos.local'];
const ADDRESSES = ['192.168.1.20', '127.0.0.1', 'fe80::1:2'];

const hasOpenssl = (() => {
    try {
        execFileSync('openssl', ['version'], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
})();

let made: MadeCertificate;
let cert: X509Certificate;

beforeAll(() => {
    made = makeCertificate({
        dnsNames: NAMES,
        ipAddresses: ADDRESSES,
        validDays: MAX_VALID_DAYS,
        now: () => NOW_MS,
    });
    cert = new X509Certificate(made.certificatePem);
}, KEYGEN_TIMEOUT_MS);

describe('makeCertificate', () => {
    it('makes a certificate Node parses, signed by its own key, with the key it hands back', () => {
        expect(cert.verify(cert.publicKey)).toBe(true);
        expect(cert.checkPrivateKey(createPrivateKey(made.privateKeyPem))).toBe(true);
        expect(cert.publicKey.asymmetricKeyType).toBe('rsa');
        expect(cert.publicKey.asymmetricKeyDetails?.modulusLength).toBe(2048);
        expect(made.privateKeyPem).toMatch(/^-----BEGIN PRIVATE KEY-----\n/);
    });

    it('is self-signed for its first name, not a CA, and serves TLS only', () => {
        expect(cert.subject).toBe('CN=chimeraos.local');
        expect(cert.issuer).toBe('CN=chimeraos.local');
        expect(cert.ca).toBe(false);
        expect(cert.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']);
    });

    it('writes key usage as DER asks: critical, with its five padding bits counted', () => {
        /* keyUsage (2.5.29.15), critical, BIT STRING 05 A0: digitalSignature and keyEncipherment */
        expect(cert.raw.toString('hex')).toContain('0603551d0f0101ff0404030205a0');
        /* basicConstraints (2.5.29.19), critical, an empty SEQUENCE: CA false; openssl may be absent */
        expect(cert.raw.toString('hex')).toContain('0603551d130101ff04023000');
        /* extKeyUsage (2.5.29.37), not critical: serverAuth */
        expect(cert.raw.toString('hex')).toContain('0603551d25040c300a06082b06010505070301');
    });

    it('names every DNS name and address in its SAN', () => {
        expect(cert.subjectAltName).toBe(
            'DNS:chimeraos.local, DNS:gameslate-chimeraos.local, ' +
                'IP Address:192.168.1.20, IP Address:127.0.0.1, IP Address:FE80:0:0:0:0:0:1:2',
        );
        for (const name of NAMES) expect(cert.checkHost(name)).toBe(name);
        for (const address of ['192.168.1.20', '127.0.0.1'])
            expect(cert.checkIP(address)).toBe(address);
        expect(cert.checkIP('fe80::1:2')).toBe('fe80::1:2');
        expect(cert.checkHost('chimeraos-2.local')).toBeUndefined();
        expect(cert.checkIP('192.168.1.21')).toBeUndefined();
    });

    it('is valid from the clock, to the second, for the days asked', () => {
        expect(cert.validFromDate.getTime()).toBe(NOT_BEFORE_MS);
        expect(cert.validToDate.getTime()).toBe(NOT_BEFORE_MS + MAX_VALID_DAYS * DAY_MS);
    });

    it('gives its SHA-256 fingerprint in groups of four', () => {
        expect(made.fingerprint).toMatch(/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/);
        expect(made.fingerprint.replaceAll(' ', '')).toBe(cert.fingerprint256.replaceAll(':', ''));
    });

    it(
        'has a random, positive, 16-byte serial',
        () => {
            expect(cert.serialNumber).toMatch(/^[4-7][0-9A-F]{31}$/);
            const again = makeCertificate({
                dnsNames: NAMES,
                ipAddresses: [],
                validDays: 1,
                now: () => NOW_MS,
            });
            expect(new X509Certificate(again.certificatePem).serialNumber).not.toBe(
                cert.serialNumber,
            );
            expect(again.privateKeyPem).not.toBe(made.privateKeyPem);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'writes an end date past 2049 as Node reads it back',
        () => {
            const late = makeCertificate({
                dnsNames: ['pc.local'],
                ipAddresses: [],
                validDays: MAX_VALID_DAYS,
                now: () => Date.UTC(2049, 6, 1),
            });
            const parsed = new X509Certificate(late.certificatePem);
            expect(parsed.validToDate.getTime()).toBe(
                Date.UTC(2049, 6, 1) - NOT_BEFORE_SKEW_MS + MAX_VALID_DAYS * DAY_MS,
            );
            expect(parsed.verify(createPublicKey(late.privateKeyPem))).toBe(true);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it(
        'takes a first name of exactly 64 characters as its common name',
        () => {
            const name = `${'a'.repeat(58)}.local`;
            const made64 = makeCertificate({
                dnsNames: [name],
                ipAddresses: [],
                validDays: 1,
                now: () => NOW_MS,
            });
            expect(new X509Certificate(made64.certificatePem).subject).toBe(`CN=${name}`);
        },
        KEYGEN_TIMEOUT_MS,
    );

    it.each([
        ['no DNS name', { dnsNames: [] }, /at least one DNS name/],
        ['a bad second name', { dnsNames: ['pc.local', 'my pc.local'] }, /not a .local name/],
        ['a name outside .local', { dnsNames: ['bank.example'] }, /not a .local name/],
        ['an address as a name', { dnsNames: ['192.168.1.20'] }, /not a .local name/],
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
        ['a name with a space', { dnsNames: ['my pc.local'] }, /not a .local name/],
        ['a name with a leading hyphen', { dnsNames: ['-pc.local'] }, /not a .local name/],
        ['a non-ASCII name', { dnsNames: ['pc-é.local'] }, /not a .local name/],
        ['a first name of 65 characters', { dnsNames: [`${'a'.repeat(59)}.local`] }, /over 64/],
        ['a bad address', { ipAddresses: ['192.168.1'] }, /not an IP address/],
        ['a lifetime over 825 days', { validDays: 826 }, /1 to 825/],
        ['a lifetime of 0 days', { validDays: 0 }, /1 to 825/],
        ['a part day', { validDays: 1.5 }, /1 to 825/],
    ])('refuses %s', (_label, change, error) => {
        const request = {
            dnsNames: NAMES,
            ipAddresses: ADDRESSES,
            validDays: 30,
            now: () => NOW_MS,
        };
        expect(() => makeCertificate({ ...request, ...change })).toThrow(error);
    });
});

/** Connects to a TLS server serving `made`, trusting only that certificate, and says how it went. */
async function handshake(options: { servername?: string }): Promise<string> {
    const server = tls.createServer(
        { cert: made.certificatePem, key: made.privateKeyPem },
        socket => socket.end(),
    );
    server.on('tlsClientError', () => undefined);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
        return await new Promise<string>(resolve => {
            const socket = tls.connect({
                host: '127.0.0.1',
                port,
                ca: made.certificatePem,
                ...options,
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
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
}

describe('a TLS handshake with the certificate', () => {
    it('connects to each of its names, trusting only the certificate', async () => {
        for (const servername of NAMES) expect(await handshake({ servername })).toBe('connected');
    });

    it('connects to one of its addresses, with no name sent', async () => {
        expect(await handshake({})).toBe('connected');
    });

    it('refuses a name it does not hold', async () => {
        expect(await handshake({ servername: 'chimeraos-2.local' })).toBe(
            'ERR_TLS_CERT_ALTNAME_INVALID',
        );
    });
});

describe.skipIf(!hasOpenssl)('openssl reads the certificate', () => {
    it('shows the extensions iOS asks for, with their criticality', () => {
        const folder = mkdtempSync(path.join(tmpdir(), 'gameslate-cert-'));
        try {
            const file = path.join(folder, 'cert.pem');
            writeFileSync(file, made.certificatePem);
            const text = execFileSync('openssl', ['x509', '-in', file, '-text', '-noout'], {
                encoding: 'utf8',
            });
            expect(text).toMatch(/Version: 3 \(0x2\)/);
            expect(text).toMatch(/Signature Algorithm: sha256WithRSAEncryption/);
            expect(text).toMatch(/Public-Key: \(2048 bit\)/);
            expect(text).toMatch(/X509v3 Basic Constraints: critical\s+CA:FALSE/);
            expect(text).toMatch(
                /X509v3 Key Usage: critical\s+Digital Signature, Key Encipherment\n/,
            );
            expect(text).toMatch(/X509v3 Extended Key Usage:\s+TLS Web Server Authentication\n/);
            expect(text).toMatch(
                /X509v3 Subject Alternative Name:\s+DNS:chimeraos\.local, DNS:gameslate-chimeraos\.local, IP Address:192\.168\.1\.20, IP Address:127\.0\.0\.1, IP Address:FE80:0:0:0:0:0:1:2\n/,
            );
        } finally {
            rmSync(folder, { recursive: true, force: true });
        }
    });
});
