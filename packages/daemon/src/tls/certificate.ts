/*
 * GameSlate's own certificate authority and the server certificate it signs, for https on the
 * network (#17, docs/specs/pairing.md, "Making the certificates", PAIRING-28 and -29). Node makes
 * keys and signs, but can't write a certificate, so this writes two fixed shapes in DER. The
 * server certificate follows Apple's rules for TLS server certificates (RSA 2048, SHA-256, at
 * most 825 days, every name in the SAN since iOS ignores the CN, EKU serverAuth); the authority
 * follows the shape mkcert installs on iPhones (CA true with no intermediates, keyCertSign only).
 */
import {
    X509Certificate,
    createHash,
    createPrivateKey,
    generateKeyPairSync,
    randomBytes,
    sign,
    type KeyObject,
} from 'node:crypto';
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
import { BlockList, isIPv4 } from 'node:net';
import { guard } from '@gameslate/sdk';

export const RSA_KEY_BITS = 2048;
/** Apple's limit for a TLS server certificate's lifetime. */
export const MAX_VALID_DAYS = 825;
/** About 20 years, as public roots run (ISRG Root X1: 2015 to 2035). Every new authority means
 * every iPhone and iPad installs and trusts a profile again, so it is made once and kept. */
export const AUTHORITY_VALID_DAYS = 7300;
const DAY_MS = 24 * 60 * 60 * 1000;
const SERIAL_BYTES = 16;
/** X.520's upper bound for a common name. */
const MAX_COMMON_NAME_CHARS = 64;
/** RFC 1035's limit for a whole name. */
const MAX_DNS_NAME_CHARS = 253;
/** RFC 7093's key identifiers: the leftmost 160 bits of a SHA-256. */
const KEY_ID_BYTES = 20;
/** How far before the clock a certificate starts: a phone whose clock runs a little behind the PC's
 * would otherwise see a "not yet valid" certificate. */
export const NOT_BEFORE_SKEW_MS = 60 * 60 * 1000;

const OID = {
    sha256WithRSAEncryption: '1.2.840.113549.1.1.11',
    commonName: '2.5.4.3',
    subjectKeyIdentifier: '2.5.29.14',
    keyUsage: '2.5.29.15',
    subjectAltName: '2.5.29.17',
    basicConstraints: '2.5.29.19',
    authorityKeyIdentifier: '2.5.29.35',
    extKeyUsage: '2.5.29.37',
    serverAuth: '1.3.6.1.5.5.7.3.1',
} as const;

/* SAN GeneralName choices, IMPLICIT over IA5String and OCTET STRING */
const SAN_DNS_NAME = 2;
const SAN_IP_ADDRESS = 7;
/* AuthorityKeyIdentifier's keyIdentifier, [0] IMPLICIT OCTET STRING */
const AKI_KEY_IDENTIFIER = 0;
/* keyUsage's named bits, first bit highest, with the bits after the last set one left as padding
 * (DER): bits 0 (digitalSignature) and 2 (keyEncipherment) for the server, 1010 0000 with 5 unused;
 * bit 5 (keyCertSign) for the authority, 0000 01 with 2 unused */
const SERVER_KEY_USAGE = { bits: Buffer.from([0b1010_0000]), unused: 5 };
const AUTHORITY_KEY_USAGE = { bits: Buffer.from([0b0000_0100]), unused: 2 };

/* Only `.local` names (the PC's own mDNS names, PAIRING-29): a key that names anything else
 * could pose as it. Each label is letters, digits and hyphens (RFC 1123), ASCII only, since a
 * SAN's dNSName is an IA5String. */
const LOCAL_DNS_NAME = /^((?!-)[a-z0-9-]{1,63}(?<!-)\.)+local$/i;
/* Only the addresses a home network gives the PC (RFC 1918, link-local, loopback, IPv6 unique
 * local): a certificate every trusting device accepts must not name a public address. */
const PRIVATE_ADDRESSES = new BlockList();
for (const [network, prefix] of [
    ['10.0.0.0', 8],
    ['172.16.0.0', 12],
    ['192.168.0.0', 16],
    ['169.254.0.0', 16],
    ['127.0.0.0', 8],
] as const) {
    PRIVATE_ADDRESSES.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
    ['::1', 128],
    ['fe80::', 10],
    ['fc00::', 7],
] as const) {
    PRIVATE_ADDRESSES.addSubnet(network, prefix, 'ipv6');
}
/** Whether a certificate may hold this address: a home network's (RFC 1918, link-local,
 * loopback, IPv6 unique local). */
export function isHomeAddress(address: string): boolean {
    return PRIVATE_ADDRESSES.check(address, isIPv4(address) ? 'ipv4' : 'ipv6');
}

/** Whether a certificate may hold this name: a `.local` name of letters, digits and hyphens. */
export function isLocalDnsName(name: string): boolean {
    return name.length <= MAX_DNS_NAME_CHARS && LOCAL_DNS_NAME.test(name);
}

/* The authority's name, shown in iOS's Certificate Trust Settings. Plain enough that Node's
 * `subject` gives it back unescaped as `CN=<name>` (it escapes a leading or trailing space), which is how signing rebuilds the issuer. */
const AUTHORITY_NAME = /^[A-Za-z0-9]([A-Za-z0-9 .-]*[A-Za-z0-9.-])?$/;

export interface MadeCertificate {
    certificatePem: string;
    /** PKCS #8. Kept only in GameSlate's settings folder, never logged (PAIRING-02, when wired). */
    privateKeyPem: string;
    /** SHA-256 of the certificate, upper-case hex in groups of four: `AB12 CD34 …`. */
    fingerprint: string;
}

export interface AuthorityRequest {
    /** Its common name, such as `GameSlate on chimeraos`: what a device lists it as. */
    name: string;
    /** Milliseconds since the epoch: the authority is valid from this moment. */
    now: () => number;
}

export interface ServerCertificateRequest {
    /** The authority that signs it, as `makeAuthority` gave it. */
    authority: Pick<MadeCertificate, 'certificatePem' | 'privateKeyPem'>;
    /** The names the certificate answers to; the first is also its common name. */
    dnsNames: readonly string[];
    ipAddresses: readonly string[];
    validDays: number;
    /** Milliseconds since the epoch: the certificate is valid from this moment. */
    now: () => number;
}

/** A new key pair and a self-signed certificate authority for it, valid AUTHORITY_VALID_DAYS.
 * Throws on a name it can't hold. */
export function makeAuthority({ name, now }: AuthorityRequest): MadeCertificate {
    checkAuthorityName(name);
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: RSA_KEY_BITS });
    const spki = publicKey.export({ type: 'spki', format: 'der' });
    const subject = commonNameOnly(name);
    const keyId = keyIdOf(spki);
    const der = signCertificate(
        {
            issuer: subject,
            subject,
            notBeforeMs: now() - NOT_BEFORE_SKEW_MS,
            validDays: AUTHORITY_VALID_DAYS,
            spki,
            extensions: [
                /* CA true, path length 0: it signs server certificates, never another authority */
                extension(OID.basicConstraints, true, sequence(derBoolean(true), smallInteger(0))),
                extension(OID.keyUsage, true, keyUsage(AUTHORITY_KEY_USAGE)),
                extension(OID.subjectKeyIdentifier, false, octetString(keyId)),
            ],
        },
        privateKey,
    );
    return made(der, privateKey);
}

/** A new key pair and a server certificate for it, signed by `authority`. Throws on a name,
 * address or lifetime the certificate can't hold, an authority this maker didn't make, or a
 * lifetime that would outlast the authority's. */
export function signServerCertificate(request: ServerCertificateRequest): MadeCertificate {
    const commonName = checkServerRequest(request);
    const authority = new X509Certificate(request.authority.certificatePem);
    const authorityKey = createPrivateKey(request.authority.privateKeyPem);
    const issuer = issuerOf(authority, authorityKey);
    /* x509Time keeps whole seconds; the lifetime counts from the backdated start, so it stays
     * within MAX_VALID_DAYS */
    const notBeforeMs = request.now() - NOT_BEFORE_SKEW_MS;
    /* eslint-disable-next-line gameslate/no-manual-guard -- toISOString throws on an invalid date, so the message is built only when the check fails */
    if (notBeforeMs + request.validDays * DAY_MS > authority.validToDate.getTime())
        throw new Error(
            `a server certificate can't outlast its authority (valid to ${authority.validToDate.toISOString()})`,
        );
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: RSA_KEY_BITS });
    const spki = publicKey.export({ type: 'spki', format: 'der' });
    const der = signCertificate(
        {
            issuer,
            subject: commonNameOnly(commonName),
            notBeforeMs,
            validDays: request.validDays,
            spki,
            extensions: [
                /* an empty SEQUENCE is CA false: DER leaves a default out */
                extension(OID.basicConstraints, true, sequence()),
                extension(OID.keyUsage, true, keyUsage(SERVER_KEY_USAGE)),
                extension(OID.extKeyUsage, false, sequence(oid(OID.serverAuth))),
                extension(OID.subjectAltName, false, sequence(...altNames(request))),
                extension(OID.subjectKeyIdentifier, false, octetString(keyIdOf(spki))),
                extension(
                    OID.authorityKeyIdentifier,
                    false,
                    sequence(
                        contextTag(
                            AKI_KEY_IDENTIFIER,
                            false,
                            keyIdOf(authorityPublicKey(authority)),
                        ),
                    ),
                ),
            ],
        },
        authorityKey,
    );
    const leaf = new X509Certificate(der);
    /* a backstop no test reaches: issuerOf only rebuilds names Node prints unescaped, so this
     * fires only if that rule and the encoding drift apart */
    guard(
        leaf.checkIssued(authority) && leaf.verify(authority.publicKey),
        'the server certificate does not chain to its authority',
    );
    return made(der, privateKey);
}

/** SHA-256 of a certificate's DER, as the spec shows it (PAIRING-20): groups of four. */
export function fingerprintOf(der: Buffer): string {
    const hex = createHash('sha256').update(der).digest('hex').toUpperCase();
    return (hex.match(/.{4}/g) ?? []).join(' ');
}

/** RFC 7093's method 4: the leftmost 160 bits of the SHA-256 of the whole SubjectPublicKeyInfo. */
export function keyIdOf(spki: Buffer): Buffer {
    return createHash('sha256').update(spki).digest().subarray(0, KEY_ID_BYTES);
}

interface CertificateParts {
    issuer: Buffer;
    subject: Buffer;
    notBeforeMs: number;
    validDays: number;
    spki: Buffer;
    extensions: Buffer[];
}

function signCertificate(parts: CertificateParts, signingKey: KeyObject): Buffer {
    const signatureAlgorithm = sequence(oid(OID.sha256WithRSAEncryption), derNull());
    const tbs = sequence(
        contextTag(0, true, smallInteger(2) /* v3 */),
        unsignedInteger(randomSerial()),
        signatureAlgorithm,
        parts.issuer,
        sequence(
            x509Time(parts.notBeforeMs),
            x509Time(parts.notBeforeMs + parts.validDays * DAY_MS),
        ),
        parts.subject,
        parts.spki,
        contextTag(3, true, sequence(...parts.extensions)),
    );
    return sequence(tbs, signatureAlgorithm, bitString(sign('sha256', tbs, signingKey)));
}

function made(der: Buffer, privateKey: KeyObject): MadeCertificate {
    return {
        certificatePem: toPem('CERTIFICATE', der),
        privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        fingerprint: fingerprintOf(der),
    };
}

const commonNameOnly = (name: string): Buffer =>
    sequence(set(sequence(oid(OID.commonName), utf8String(name))));

function checkAuthorityName(name: string): void {
    guard(
        name.length <= MAX_COMMON_NAME_CHARS && AUTHORITY_NAME.test(name),
        `not a name an authority can hold: ${name}`,
    );
}

/** The authority's subject as DER, rebuilt from its common name, once it is an authority this
 * maker made and the key is its own. */
function issuerOf(authority: X509Certificate, key: KeyObject): Buffer {
    const name = /^CN=(.*)$/.exec(authority.subject)?.[1];
    guard(
        authority.ca && name !== undefined,
        `not an authority GameSlate made: ${authority.subject}`,
    );
    checkAuthorityName(name);
    guard(
        authority.checkPrivateKey(key),
        "the authority's private key does not match its certificate",
    );
    return commonNameOnly(name);
}

const authorityPublicKey = (authority: X509Certificate): Buffer =>
    authority.publicKey.export({ type: 'spki', format: 'der' });

function checkServerRequest({
    dnsNames,
    ipAddresses,
    validDays,
}: ServerCertificateRequest): string {
    const [commonName] = dnsNames;
    guard(commonName !== undefined, 'a certificate needs at least one DNS name');
    for (const dnsName of dnsNames) {
        guard(isLocalDnsName(dnsName), `not a .local name a certificate can hold: ${dnsName}`);
    }
    guard(
        commonName.length <= MAX_COMMON_NAME_CHARS,
        `the first DNS name is over ${MAX_COMMON_NAME_CHARS} characters: ${commonName}`,
    );
    for (const address of ipAddresses) {
        ipAddressBytes(address);
        guard(isHomeAddress(address), `not a private address a certificate can hold: ${address}`);
    }
    guard(
        Number.isInteger(validDays) && !(validDays < 1) && !(validDays > MAX_VALID_DAYS),
        `a certificate's lifetime is 1 to ${MAX_VALID_DAYS} whole days, not ${validDays}`,
    );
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

const keyUsage = ({ bits, unused }: { bits: Buffer; unused: number }): Buffer =>
    bitString(bits, unused);

function altNames({ dnsNames, ipAddresses }: ServerCertificateRequest): Buffer[] {
    return [
        ...dnsNames.map(n => contextTag(SAN_DNS_NAME, false, Buffer.from(n, 'ascii'))),
        ...ipAddresses.map(a => contextTag(SAN_IP_ADDRESS, false, ipAddressBytes(a))),
    ];
}

function toPem(label: string, der: Buffer): string {
    const lines = der.toString('base64').match(/.{1,64}/g) ?? [];
    return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}
