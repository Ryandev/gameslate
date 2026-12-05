import { describe, expect, it } from 'vitest';
import {
    allowedHosts,
    extraAllowedHosts,
    hostOf,
    interfaceAddresses,
    isAllowedHost,
} from './host-allowlist.js';

describe('hostOf', () => {
    it.each([
        ['localhost:4310', 'localhost'],
        ['N64Mini.Local:4310', 'n64mini.local'],
        ['192.168.1.20', '192.168.1.20'],
        ['[::1]:4310', '::1'],
        ['[fe80::1]', 'fe80::1'],
        ['', null],
        [undefined, null],
        ['[', null],
    ])('%j is %j', (header, want) => {
        expect(hostOf(header)).toBe(want);
    });
});

describe('isAllowedHost', () => {
    const allowed = allowedHosts(
        ['n64mini', 'n64mini.local', 'gameslate-n64mini.local'],
        ['192.168.1.20', 'fe80::1'],
        ['pc.lan'],
    );

    it.each([
        ['localhost:4310', true],
        ['127.0.0.1:4310', true],
        ['[::1]:4310', true],
        ['n64mini:4310', true],
        ['n64mini.local:4310', true],
        ['gameslate-n64mini.local', true],
        ['192.168.1.20:4310', true],
        ['[fe80::1]:4310', true],
        ['PC.LAN:4310', true],
        /* a rebinding page keeps its own name in Host */
        ['evil.example:4310', false],
        ['n64mini.local.evil.example', false],
        ['192.168.1.21:4310', false],
        [undefined, false],
    ])('%j: %s', (header, want) => {
        expect(isAllowedHost(header, allowed)).toBe(want);
    });
});

describe('interfaceAddresses', () => {
    it("lists every interface's addresses, without an IPv6 zone", () => {
        const nets = {
            lo: [{ address: '127.0.0.1' }],
            wlan0: [{ address: '192.168.1.20' }, { address: 'FE80::1%wlan0' }],
            down: undefined,
        };
        expect(interfaceAddresses(nets)).toEqual(['127.0.0.1', '192.168.1.20', 'fe80::1']);
    });
});

describe('extraAllowedHosts', () => {
    it('splits on commas and drops blanks', () => {
        expect(extraAllowedHosts(' pc.lan, ,Gaming.Home ')).toEqual(['pc.lan', 'gaming.home']);
        expect(extraAllowedHosts(undefined)).toEqual([]);
    });
});
