/*
 * The self-signed certificate GameSlate serves https with on the network (#17,
 * docs/specs/pairing.md, "Making the certificate"). Node makes the key and signs, but can't write
 * a certificate, so this writes one fixed shape in DER: the one the spike's openssl certificate
 * had, which iOS accepted (Apple's rules for TLS server certificates: RSA 2048, SHA-256, at most
 * 825 days, every name in the SAN since iOS ignores the CN, EKU serverAuth).
 */
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import {
    bitString,
    contextTag,
    derBoolean,
    derNull,
    ipAddressBytes,
    octetString,
    oid,
    sequence,
    set,
    smallInteger,
    unsignedInteger,
    utf8String,
    x509Time,
} from './der.js';

export const RSA_KEY_BITS = 2048;
/** Apple's limit for a TLS server certificate's lifetime. */
export const MAX_VALID_DAYS = 825;
const DAY_MS = 24 * 60 * 60 * 1000;
const SERIAL_BYTES = 16;
/** X.520's upper bound for a common name. */
const MAX_COMMON_NAME_CHARS = 64;
/** RFC 1035's limit for a whole name. */
const MAX_DNS_NAME_CHARS = 253;
/** How far before the clock a certificate starts: a phone whose clock runs a little behind the PC's
 * would otherwise see a "not yet valid" certificate on top of the self-signed warning. */
export const NOT_BEFORE_SKEW_MS = 60 * 60 * 1000;

const OID = {
    sha256WithRSAEncryption: '1.2.840.113549.1.1.11',
    commonName: '2.5.4.3',
    subjectAltName: '2.5.29.17',
    basicConstraints: '2.5.29.19',
    keyUsage: '2.5.29.15',
    extKeyUsage: '2.5.29.37',
    serverAuth: '1.3.6.1.5.5.7.3.1',
} as const;

/* SAN GeneralName choices, IMPLICIT over IA5String and OCTET STRING */
const SAN_DNS_NAME = 2;
const SAN_IP_ADDRESS = 7;
/* keyUsage's named bits 0 (digitalSignature) and 2 (keyEncipherment), first bit highest: 1010 0000,
 * with the 5 bits after the last set one left as padding, as DER requires */
const KEY_USAGE_BITS = Buffer.from([0b1010_0000]);
const KEY_USAGE_UNUSED_BITS = 5;

/* Only `.local` names (the PC's own mDNS names, PAIRING-01): a key that names anything else
 * could pose as it. Each label is letters, digits and hyphens (RFC 1123), ASCII only, since a
 * SAN's dNSName is an IA5String. */
const LOCAL_DNS_NAME = /^((?!-)[a-z0-9-]{1,63}(?<!-)\.)+local$/i;

export interface CertificateRequest {
    /** The names the certificate answers to; the first is also its common name. */
    dnsNames: readonly string[];
    ipAddresses: readonly string[];
    validDays: number;
    /** Milliseconds since the epoch: the certificate is valid from this moment. */
    now: () => number;
}

export interface MadeCertificate {
    certificatePem: string;
    /** PKCS #8. Kept only in GameSlate's settings folder, never logged (PAIRING-02, when wired). */
    privateKeyPem: string;
    /** SHA-256 of the certificate, upper-case hex in groups of four: `AB12 CD34 …`. */
    fingerprint: string;
}

/** A new key pair and a self-signed certificate for it. Throws on a name, address or lifetime
 * the certificate can't hold. */
export function makeCertificate(request: CertificateRequest): MadeCertificate {
    const commonName = checkRequest(request);
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: RSA_KEY_BITS });
    /* x509Time keeps whole seconds; the lifetime counts from the backdated start, so it stays
     * within MAX_VALID_DAYS */
    const notBeforeMs = request.now() - NOT_BEFORE_SKEW_MS;
    const signatureAlgorithm = sequence(oid(OID.sha256WithRSAEncryption), derNull());
    const name = sequence(set(sequence(oid(OID.commonName), utf8String(commonName))));
    const tbs = sequence(
        contextTag(0, true, smallInteger(2) /* v3 */),
        unsignedInteger(randomSerial()),
        signatureAlgorithm,
        name,
        sequence(x509Time(notBeforeMs), x509Time(notBeforeMs + request.validDays * DAY_MS)),
        name,
        publicKey.export({ type: 'spki', format: 'der' }),
        contextTag(3, true, sequence(...extensions(request))),
    );
    const der = sequence(tbs, signatureAlgorithm, bitString(sign('sha256', tbs, privateKey)));
    return {
        certificatePem: toPem('CERTIFICATE', der),
        privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        fingerprint: fingerprintOf(der),
    };
}

/** SHA-256 of a certificate's DER, as the spec shows it (PAIRING-20): groups of four. */
export function fingerprintOf(der: Buffer): string {
    const hex = createHash('sha256').update(der).digest('hex').toUpperCase();
    return (hex.match(/.{4}/g) ?? []).join(' ');
}

function checkRequest({ dnsNames, ipAddresses, validDays }: CertificateRequest): string {
    const [commonName] = dnsNames;
    if (commonName === undefined) throw new Error('a certificate needs at least one DNS name');
    for (const dnsName of dnsNames) {
        if (dnsName.length > MAX_DNS_NAME_CHARS || !LOCAL_DNS_NAME.test(dnsName))
            throw new Error(`not a .local name a certificate can hold: ${dnsName}`);
    }
    if (commonName.length > MAX_COMMON_NAME_CHARS) {
        throw new Error(
            `the first DNS name is over ${MAX_COMMON_NAME_CHARS} characters: ${commonName}`,
        );
    }
    for (const address of ipAddresses) ipAddressBytes(address);
    if (!Number.isInteger(validDays) || validDays < 1 || validDays > MAX_VALID_DAYS) {
        throw new Error(
            `a certificate's lifetime is 1 to ${MAX_VALID_DAYS} whole days, not ${validDays}`,
        );
    }
    return commonName;
}

/** 16 random bytes, positive and with no leading zero byte, so DER keeps all 16 (RFC 5280 asks
 * for a positive serial; the CA/Browser Forum for at least 64 random bits). */
function randomSerial(): Buffer {
    const serial = randomBytes(SERIAL_BYTES);
    serial[0] = ((serial[0] ?? 0) & 0x7f) | 0x40;
    return serial;
}

function extension(id: string, critical: boolean, value: Buffer): Buffer {
    return sequence(oid(id), ...(critical ? [derBoolean(true)] : []), octetString(value));
}

function extensions({ dnsNames, ipAddresses }: CertificateRequest): Buffer[] {
    const altNames = [
        ...dnsNames.map(n => contextTag(SAN_DNS_NAME, false, Buffer.from(n, 'ascii'))),
        ...ipAddresses.map(a => contextTag(SAN_IP_ADDRESS, false, ipAddressBytes(a))),
    ];
    return [
        /* an empty SEQUENCE is CA false: DER leaves a default out */
        extension(OID.basicConstraints, true, sequence()),
        extension(OID.keyUsage, true, bitString(KEY_USAGE_BITS, KEY_USAGE_UNUSED_BITS)),
        extension(OID.extKeyUsage, false, sequence(oid(OID.serverAuth))),
        extension(OID.subjectAltName, false, sequence(...altNames)),
    ];
}

function toPem(label: string, der: Buffer): string {
    const lines = der.toString('base64').match(/.{1,64}/g) ?? [];
    return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}
