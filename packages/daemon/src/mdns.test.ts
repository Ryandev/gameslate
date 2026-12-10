import { describe, expect, it, vi } from 'vitest';
import { decodeQName, mdnsAnswerFor, pairingUrls } from './mdns.js';

const NAME = 'gameslate-chimera.local';
const label = (s: string) => [s.length, ...Buffer.from(s)];
const qname = (name: string) => [...name.split('.').flatMap(label), 0];
function query(name: string, qtype = 1, flags = 0): Buffer {
    const header = [0, 0, flags >> 8, flags & 0xff, 0, 1, 0, 0, 0, 0, 0, 0];
    return Buffer.from([...header, ...qname(name), 0, qtype, 0, 1]);
}

describe('decodeQName', () => {
    it('reads labels, lower-cased', () => {
        expect(decodeQName(Buffer.from(qname('GameSlate-X.Local')), 0)).toEqual({
            name: 'gameslate-x.local',
            nextOffset: 19,
        });
    });
    it('follows a compression pointer and continues after the pointer', () => {
        const buf = Buffer.from([...qname('local'), ...label('host'), 0xc0, 0x00, 0xaa]);
        expect(decodeQName(buf, 7)).toEqual({ name: 'host.local', nextOffset: 14 });
    });
    it('a pointer loop or truncated name does not hang or overrun', () => {
        expect(decodeQName(Buffer.from([0xc0, 0x00]), 0)?.name).toBe('');
        expect(decodeQName(Buffer.from([5, 0x61]), 0)).toBeNull();
        expect(decodeQName(Buffer.from([0xc0]), 0)).toBeNull();
    });
});

describe('mdnsAnswerFor', () => {
    const ip = () => '192.168.1.20';

    it('answers an A query with an authoritative record for the LAN IP', () => {
        const answer = mdnsAnswerFor(query(NAME), NAME, ip);
        expect(answer?.readUInt16BE(2)).toBe(0x8400);
        expect(answer?.readUInt16BE(6)).toBe(1);
        expect([...(answer?.subarray(-4) ?? [])]).toEqual([192, 168, 1, 20]);
        expect(answer?.readUInt32BE(answer.length - 10)).toBe(120);
    });
    it('answers ANY, matches case-insensitively', () => {
        expect(mdnsAnswerFor(query('GAMESLATE-chimera.LOCAL', 255), NAME, ip)).not.toBeNull();
    });
    it.each([
        ['another name', query('printer.local')],
        ['an AAAA query', query(NAME, 28)],
        ['a response', query(NAME, 1, 0x8400)],
        ['a short packet', Buffer.alloc(5)],
    ])('ignores %s', (_name, msg) => {
        expect(mdnsAnswerFor(msg, NAME, ip)).toBeNull();
    });
    it('looks the IP up only for a matching query, and stays silent without one', () => {
        const getIp = vi.fn(() => null);
        expect(mdnsAnswerFor(query('printer.local'), NAME, getIp)).toBeNull();
        expect(getIp).not.toHaveBeenCalled();
        expect(mdnsAnswerFor(query(NAME), NAME, getIp)).toBeNull();
        expect(getIp).toHaveBeenCalledOnce();
    });
});

describe('pairingUrls', () => {
    it('links by the mDNS name and the LAN IP, carrying the pairing token', () => {
        expect(
            pairingUrls(
                { pairingToken: 'abc', mdnsFqdn: 'gameslate-pc.local' },
                4310,
                '192.168.1.5',
            ),
        ).toEqual({
            mdnsUrl: 'http://gameslate-pc.local:4310/#token=abc',
            lanUrl: 'http://192.168.1.5:4310/#token=abc',
        });
    });

    it('has no LAN link without an IP, and no token part without a token', () => {
        expect(
            pairingUrls({ pairingToken: null, mdnsFqdn: 'gameslate-pc.local' }, 4310, null),
        ).toEqual({
            mdnsUrl: 'http://gameslate-pc.local:4310/',
            lanUrl: null,
        });
    });
});
