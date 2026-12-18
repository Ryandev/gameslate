/*
 * The few DER types one X.509 certificate needs (X.690), written by hand so GameSlate makes its
 * certificate with no dependency (docs/specs/pairing.md, "Making the certificates"). Only what
 * certificate.ts writes is here: no parser, no other types.
 */
import { isIPv4, isIPv6 } from 'node:net';

const TAG = {
    boolean: 0x01,
    integer: 0x02,
    bitString: 0x03,
    octetString: 0x04,
    null: 0x05,
    oid: 0x06,
    utf8String: 0x0c,
    utcTime: 0x17,
    generalizedTime: 0x18,
    sequence: 0x30,
    set: 0x31,
} as const;

/** A tag, its length and its content. */
export function tlv(tag: number, content: Buffer): Buffer {
    const length = content.length;
    if (length < 0x80) return Buffer.concat([Buffer.from([tag, length]), content]);
    const lengthBytes: number[] = [];
    for (let rest = length; rest > 0; rest = Math.floor(rest / 0x100)) {
        lengthBytes.unshift(rest % 0x100);
    }
    return Buffer.concat([Buffer.from([tag, 0x80 | lengthBytes.length, ...lengthBytes]), content]);
}

export const sequence = (...parts: Buffer[]): Buffer => tlv(TAG.sequence, Buffer.concat(parts));
export const set = (...parts: Buffer[]): Buffer => tlv(TAG.set, Buffer.concat(parts));
export const derNull = (): Buffer => tlv(TAG.null, Buffer.alloc(0));
export const derBoolean = (value: boolean): Buffer =>
    tlv(TAG.boolean, Buffer.from([value ? 0xff : 0x00]));
export const octetString = (content: Buffer): Buffer => tlv(TAG.octetString, content);
export const utf8String = (text: string): Buffer => tlv(TAG.utf8String, Buffer.from(text, 'utf8'));

/** A BIT STRING whose last `unusedBits` bits are padding (0 for a signature or a key). */
export function bitString(content: Buffer, unusedBits = 0): Buffer {
    if (!Number.isInteger(unusedBits) || unusedBits < 0 || unusedBits > 7) {
        throw new Error(`a bit string pads 0..7 bits, not ${unusedBits}`);
    }
    return tlv(TAG.bitString, Buffer.concat([Buffer.from([unusedBits]), content]));
}

/** A non-negative INTEGER from its big-endian bytes, in DER's shortest form. */
export function unsignedInteger(bytes: Buffer): Buffer {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start++;
    const trimmed = bytes.subarray(start);
    /* a set top bit would read as negative: DER puts a zero byte before it */
    const first = trimmed[0] ?? 0;
    const content = first >= 0x80 ? Buffer.concat([Buffer.from([0]), trimmed]) : trimmed;
    return tlv(TAG.integer, content.length === 0 ? Buffer.from([0]) : content);
}

export const smallInteger = (value: number): Buffer => {
    if (!Number.isInteger(value) || value < 0 || value > 0x7f) {
        throw new Error(`smallInteger takes 0..127, not ${value}`);
    }
    return tlv(TAG.integer, Buffer.from([value]));
};

/** An OBJECT IDENTIFIER from its dotted form (`2.5.29.17`). */
export function oid(dotted: string): Buffer {
    const arcs = dotted.split('.').map(Number);
    const [first, second, ...rest] = arcs;
    if (
        first === undefined ||
        second === undefined ||
        arcs.some(a => !Number.isSafeInteger(a) || a < 0)
    ) {
        throw new Error(`not an object identifier: ${dotted}`);
    }
    const bytes: number[] = [];
    for (const arc of [first * 40 + second, ...rest]) {
        const base128: number[] = [arc % 0x80];
        for (let high = Math.floor(arc / 0x80); high > 0; high = Math.floor(high / 0x80)) {
            base128.unshift(0x80 | (high % 0x80));
        }
        bytes.push(...base128);
    }
    return tlv(TAG.oid, Buffer.from(bytes));
}

/** A context-specific tag: constructed (EXPLICIT, wrapping `content` whole) or primitive
 * (IMPLICIT, replacing a primitive type's tag). */
export function contextTag(n: number, constructed: boolean, content: Buffer): Buffer {
    /* 31 and up take the multi-byte tag form, which nothing here needs */
    if (!Number.isInteger(n) || n < 0 || n > 30) {
        throw new Error(`contextTag takes 0..30, not ${n}`);
    }
    return tlv(0x80 | (constructed ? 0x20 : 0) | n, content);
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/** RFC 5280 4.1.2.5: UTCTime through 2049, GeneralizedTime from 2050, both in whole seconds
 * and UTC. */
export function x509Time(ms: number): Buffer {
    const d = new Date(ms);
    const year = d.getUTCFullYear();
    if (Number.isNaN(year) || year < 1950 || year > 9999) {
        throw new Error(`a certificate can't hold the time ${ms}`);
    }
    const rest =
        pad(d.getUTCMonth() + 1, 2) +
        pad(d.getUTCDate(), 2) +
        pad(d.getUTCHours(), 2) +
        pad(d.getUTCMinutes(), 2) +
        pad(d.getUTCSeconds(), 2) +
        'Z';
    return year < 2050
        ? tlv(TAG.utcTime, Buffer.from(pad(year % 100, 2) + rest, 'ascii'))
        : tlv(TAG.generalizedTime, Buffer.from(pad(year, 4) + rest, 'ascii'));
}

/** An IP address's bytes as a SAN's iPAddress holds them: 4 for IPv4, 16 for IPv6. */
export function ipAddressBytes(address: string): Buffer {
    if (isIPv4(address)) return Buffer.from(address.split('.').map(Number));
    if (!isIPv6(address) || address.includes('%')) {
        throw new Error(`not an IP address a certificate can name: ${address}`);
    }
    /* an IPv6 address may end in dotted IPv4 (::ffff:192.168.1.2): turn that into two groups */
    const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(address);
    const hex = dotted?.[1]
        ? address.slice(0, -dotted[1].length) +
          ipAddressBytes(dotted[1])
              .toString('hex')
              .replace(/^(.{4})/, '$1:')
        : address;
    const [head = '', tail] = hex.split('::');
    const groups = (part: string | undefined): string[] => (part ? part.split(':') : []);
    const missing = 8 - groups(head).length - groups(tail).length;
    const all = [
        ...groups(head),
        ...Array<string>(tail === undefined ? 0 : missing).fill('0'),
        ...groups(tail),
    ];
    return Buffer.from(all.map(g => g.padStart(4, '0')).join(''), 'hex');
}
