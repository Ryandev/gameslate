import { describe, expect, it } from 'vitest';
import {
    bitString,
    contextTag,
    ipAddressBytes,
    oid,
    smallInteger,
    tlv,
    unsignedInteger,
    x509Time,
} from './der.js';

const hex = (b: Buffer) => b.toString('hex');

describe('DER writer', () => {
    it('writes short and long lengths', () => {
        expect(hex(tlv(0x04, Buffer.alloc(3)))).toBe('0403000000');
        expect(hex(tlv(0x04, Buffer.alloc(0x7f))).slice(0, 4)).toBe('047f');
        expect(hex(tlv(0x04, Buffer.alloc(0x80))).slice(0, 6)).toBe('048180');
        expect(hex(tlv(0x04, Buffer.alloc(0x1234))).slice(0, 8)).toBe('04821234');
    });

    it('writes object identifiers in base 128', () => {
        expect(hex(oid('1.2.840.113549.1.1.11'))).toBe('06092a864886f70d01010b');
        expect(hex(oid('2.5.29.17'))).toBe('0603551d11');
        expect(hex(oid('1.3.6.1.5.5.7.3.1'))).toBe('06082b06010505070301');
        expect(() => oid('1')).toThrow(/object identifier/);
    });

    it('writes integers in their shortest positive form', () => {
        expect(hex(unsignedInteger(Buffer.from([0x00, 0x00, 0x05])))).toBe('020105');
        expect(hex(unsignedInteger(Buffer.from([0x80])))).toBe('02020080');
        expect(hex(unsignedInteger(Buffer.from([0x00, 0x80])))).toBe('02020080');
        expect(hex(unsignedInteger(Buffer.from([0x00])))).toBe('020100');
        expect(hex(unsignedInteger(Buffer.alloc(0)))).toBe('020100');
        expect(hex(smallInteger(2))).toBe('020102');
        expect(() => smallInteger(128)).toThrow(/0..127/);
    });

    it('writes a bit string with its padding count', () => {
        expect(hex(bitString(Buffer.from([0xa0]), 5))).toBe('030205a0');
        expect(() => bitString(Buffer.from([0xa0]), 8)).toThrow(/0..7/);
    });

    it('writes context tags below 31 in one byte', () => {
        expect(hex(contextTag(3, true, Buffer.from([0x30, 0x00])))).toBe('a3023000');
        expect(hex(contextTag(7, false, Buffer.from([1, 2, 3, 4])))).toBe('870401020304');
        expect(() => contextTag(31, false, Buffer.alloc(0))).toThrow(/0..30/);
    });

    it('writes UTCTime through 2049 and GeneralizedTime from 2050, in whole seconds', () => {
        expect(x509Time(Date.UTC(2026, 11, 18, 9, 5, 7, 999)).toString('latin1')).toBe(
            '\x17\x0d261218090507Z',
        );
        expect(x509Time(Date.UTC(2049, 11, 31, 23, 59, 59)).toString('latin1')).toBe(
            '\x17\x0d491231235959Z',
        );
        expect(x509Time(Date.UTC(2050, 0, 1)).toString('latin1')).toBe('\x18\x0f20500101000000Z');
        expect(() => x509Time(Number.NaN)).toThrow(/can't hold/);
        expect(() => x509Time(Date.UTC(1949, 11, 31))).toThrow(/can't hold/);
    });

    it.each([
        ['192.168.1.20', 'c0a80114'],
        ['::1', '00000000000000000000000000000001'],
        ['fe80::1:2', 'fe800000000000000000000000010002'],
        ['2001:db8::', '20010db8000000000000000000000000'],
        ['2001:db8:0:0:1:0:0:1', '20010db8000000000001000000000001'],
        ['::ffff:192.168.1.2', '00000000000000000000ffffc0a80102'],
        ['0:0:0:0:0:ffff:1.2.3.4', '00000000000000000000ffff01020304'],
    ])('turns %s into its address bytes', (address, bytes) => {
        expect(hex(ipAddressBytes(address))).toBe(bytes);
    });

    it.each(['gameslate.local', '1.2.3', 'fe80::1%eth0', ''])(
        'refuses %j as an address',
        address => {
            expect(() => ipAddressBytes(address)).toThrow(/not an IP address/);
        },
    );
});
