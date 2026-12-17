import { describe, expect, it, vi } from 'vitest';
import { decodeQName, mdnsAnswerFor, primaryLanIp, screenUrls } from './mdns.js';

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

describe('screenUrls', () => {
    /* no pairing token since 2026-12-12: a plain link, nothing after the slash */
    it('links by the mDNS name and the LAN IP, with no token', () => {
        expect(screenUrls('gameslate-pc.local', 4310, '192.168.1.5')).toEqual({
            mdnsUrl: 'http://gameslate-pc.local:4310/',
            lanUrl: 'http://192.168.1.5:4310/',
        });
    });

    it('has no LAN link without an IP', () => {
        expect(screenUrls('gameslate-pc.local', 4310, null)).toEqual({
            mdnsUrl: 'http://gameslate-pc.local:4310/',
            lanUrl: null,
        });
    });
});

describe('primaryLanIp', () => {
    const v4 = (address: string, internal = false) => ({ address, family: 'IPv4', internal });
    /* as os.networkInterfaces() lists a Windows laptop with WSL, a VPN and Wi-Fi */
    const windowsNets = {
        'vEthernet (WSL (Hyper-V firewall))': [v4('172.24.80.1')],
        'Ethernet 3': [v4('169.254.10.2')],
        NordLynx: [v4('10.5.0.2')],
        'Wi-Fi': [v4('192.168.1.23')],
        'Loopback Pseudo-Interface 1': [v4('127.0.0.1', true)],
    };

    it("WINDOWS-13: on Windows, the Wi-Fi's address, never a virtual, VPN or link-local one", () => {
        expect(primaryLanIp(windowsNets, 'win32')).toBe('192.168.1.23');
    });

    it('WINDOWS-10: on Linux the first outside address, as before', () => {
        expect(
            primaryLanIp(
                {
                    lo: [v4('127.0.0.1', true)],
                    docker0: [v4('172.17.0.1')],
                    wlan0: [v4('192.168.1.9')],
                },
                'linux',
            ),
        ).toBe('192.168.1.9');
        expect(primaryLanIp({ 'vEthernet (x)': [v4('172.24.80.1')] }, 'linux')).toBe('172.24.80.1');
    });
});
