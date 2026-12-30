import os from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { currentOs, osFor } from '@gameslate/sources';
import {
    decodeQName,
    findPrimaryLanIp,
    getPrimaryLanIp,
    mdnsAnswerFor,
    mdnsReplyTo,
    primaryLanIp,
} from './mdns.js';

const NAME = 'gameslate-chimera.local';
const label = (s: string) => [s.length, ...Buffer.from(s)];
const qname = (name: string) => [...name.split('.').flatMap(label), 0];
function query(name: string, qtype = 1, flags = 0, id = 0): Buffer {
    const header = [id >> 8, id & 0xff, flags >> 8, flags & 0xff, 0, 1, 0, 0, 0, 0, 0, 0];
    return Buffer.from([...header, ...qname(name), 0, qtype, 0, 1]);
}

describe('decodeQName', () => {
    it('reads labels, lower-cased', () => {
        const name = 'GameSlate-X.Local';
        expect(decodeQName(Buffer.from(qname(name)), 0)).toEqual({
            name: 'gameslate-x.local',
            /* a length byte before the first label, one for the dot, and the zero that ends it */
            nextOffset: name.length + 2,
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
        expect(primaryLanIp(windowsNets, osFor('win32').network)).toBe('192.168.1.23');
    });

    it('WINDOWS-10: on Linux the first outside address, as before', () => {
        expect(
            primaryLanIp(
                {
                    lo: [v4('127.0.0.1', true)],
                    docker0: [v4('172.17.0.1')],
                    wlan0: [v4('192.168.1.9')],
                },
                osFor('linux').network,
            ),
        ).toBe('192.168.1.9');
        expect(primaryLanIp({ 'vEthernet (x)': [v4('172.24.80.1')] }, osFor('linux').network)).toBe(
            '172.24.80.1',
        );
    });
});

describe('the address among several adapters (OSNET-07)', () => {
    const v4 = (address: string) => [{ address, family: 'IPv4', internal: false }];
    const linux = osFor('linux').network;
    const windows = osFor('win32').network;

    it('OSNET-07: on Linux, the adapter the PC reaches its router through, not the first listed', () => {
        const nets = {
            enp5s0: v4('10.77.0.1'),
            virbr0: v4('192.168.122.1'),
            tun0: v4('10.8.0.2'),
            wlan0: v4('192.168.1.9'),
        };
        const route = (name: string) => ({ by: 'adapter', name }) as const;
        expect(primaryLanIp(nets, linux, [route('wlan0')])).toBe('192.168.1.9');
        /* a VPN took the default route: the next one that a phone can reach */
        expect(primaryLanIp(nets, linux, [route('tun0'), route('wlan0')])).toBe('192.168.1.9');
        expect(primaryLanIp(nets, linux, [route('tun0')])).toBe('10.77.0.1');
        expect(primaryLanIp(nets, linux, [])).toBe('10.77.0.1');
    });

    it('OSNET-07: on Windows, by the address its route table names', () => {
        const nets = {
            'Ethernet 5': v4('10.20.0.4'),
            'vEthernet (Default Switch)': v4('172.24.80.1'),
            'Wi-Fi': v4('192.168.1.23'),
        };
        const route = (address: string) => ({ by: 'address', address }) as const;
        expect(primaryLanIp(nets, windows, [route('172.24.80.1'), route('192.168.1.23')])).toBe(
            '192.168.1.23',
        );
        expect(primaryLanIp({ 'vEthernet (x)': v4('172.24.80.1') }, windows, [])).toBeNull();
    });

    it('OSNET-07: a VPN under an ordinary name, listed first, gives way to the Wi-Fi: its route, to no router, is not among them', () => {
        const nets = { home: v4('10.6.0.2'), 'Wi-Fi': v4('192.168.1.23') };
        const wifi = [{ by: 'address', address: '192.168.1.23' }] as const;
        expect(primaryLanIp(nets, windows, wifi)).toBe('192.168.1.23');
    });

    it('OSNET-07: what mDNS answers is by the routes read last, and a read that fails keeps them', async () => {
        const nets = vi
            .spyOn(os, 'networkInterfaces')
            .mockReturnValue({ enp5s0: [address('10.77.0.1')], wlan0: [address('192.168.1.9')] });
        const routes = vi.spyOn(currentOs().network, 'defaultRoutes').mockResolvedValueOnce([
            { by: 'adapter', name: 'wlan0' },
            { by: 'address', address: '192.168.1.9' },
        ]);
        try {
            expect(await findPrimaryLanIp()).toBe('192.168.1.9');
            expect(getPrimaryLanIp()).toBe('192.168.1.9');
            routes.mockRejectedValueOnce(new Error('no table'));
            expect(await findPrimaryLanIp()).toBe('192.168.1.9');
            routes.mockResolvedValueOnce([]);
            expect(await findPrimaryLanIp()).toBe('10.77.0.1');
        } finally {
            nets.mockRestore();
            routes.mockRestore();
        }
    });
    const address = (ip: string): os.NetworkInterfaceInfo => ({
        address: ip,
        family: 'IPv4',
        internal: false,
        netmask: '255.255.255.0',
        mac: '00:00:00:00:00:00',
        cidr: `${ip}/24`,
    });
});

/* Android's resolver asks once, from a port of its own, and listens only there (seen on a Pixel,
 * 2026-12-21, #17): a multicast answer to 5353 never reaches it. */
describe('NETWORK-16: a one-shot query from another port gets a plain DNS answer back', () => {
    const ip = () => '192.168.1.20';
    const ID = 0x06a2;

    it("NETWORK-16: answers to the query's own address and port, and a 5353 query to the group", () => {
        expect(mdnsReplyTo({ address: '192.168.1.247', port: 20381 })).toEqual({
            legacy: true,
            address: '192.168.1.247',
            port: 20381,
        });
        expect(mdnsReplyTo({ address: '192.168.1.34', port: 5353 })).toEqual({
            legacy: false,
            address: '224.0.0.251',
            port: 5353,
        });
    });
    it("NETWORK-16: carries the query's ID, repeats its question, and has no cache-flush bit and a 10 s TTL", () => {
        const answer = mdnsAnswerFor(query(NAME, 1, 0, ID), NAME, ip, true);
        expect(answer).not.toBeNull();
        if (!answer) return;
        expect(answer.readUInt16BE(0)).toBe(ID);
        expect(answer.readUInt16BE(2)).toBe(0x8400);
        expect(answer.readUInt16BE(4)).toBe(1); // QDCOUNT
        expect(answer.readUInt16BE(6)).toBe(1); // ANCOUNT
        const q = decodeQName(answer, 12);
        expect(q?.name).toBe(NAME);
        const qEnd = (q?.nextOffset ?? 0) + 4;
        expect(answer.readUInt16BE(qEnd - 4)).toBe(1); // QTYPE A
        expect(answer.readUInt16BE(qEnd - 2)).toBe(1); // QCLASS IN
        const a = decodeQName(answer, qEnd);
        expect(a?.name).toBe(NAME);
        const rr = a?.nextOffset ?? 0;
        expect(answer.readUInt16BE(rr + 2)).toBe(0x0001); // IN, no cache-flush
        expect(answer.readUInt32BE(rr + 4)).toBe(10);
        expect([...answer.subarray(-4)]).toEqual([192, 168, 1, 20]);
    });
    it('NETWORK-16: a multicast answer keeps ID 0, no question, the cache-flush bit and 120 s', () => {
        const answer = mdnsAnswerFor(query(NAME, 1, 0, ID), NAME, ip);
        expect(answer).not.toBeNull();
        if (!answer) return;
        expect(answer.readUInt16BE(0)).toBe(0);
        expect(answer.readUInt16BE(4)).toBe(0);
        const a = decodeQName(answer, 12);
        expect(answer.readUInt16BE((a?.nextOffset ?? 0) + 2)).toBe(0x8001);
    });
});
