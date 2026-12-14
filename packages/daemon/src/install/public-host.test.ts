import { describe, expect, it } from 'vitest';
import { isPrivateAddress, privateHostProblem, publicOnlyFetch } from './public-host.js';

describe('isPrivateAddress', () => {
    it.each([
        ['127.0.0.1', true],
        ['10.1.2.3', true],
        ['172.16.0.1', true],
        ['172.31.255.255', true],
        ['192.168.1.20', true],
        ['169.254.169.254', true],
        ['100.100.1.1', true],
        ['0.0.0.0', true],
        ['224.0.0.251', true],
        ['::1', true],
        ['::', true],
        ['fe80::1', true],
        ['fd12:3456::1', true],
        ['::ffff:192.168.1.1', true],
        ['::ffff:127.0.0.1', true],
        ['::ffff:c0a8:101', true],
        /* NAT64, 6to4 and IPv4-compatible forms, judged by the IPv4 address they carry (L2) */
        ['64:ff9b::7f00:1', true],
        ['64:ff9b::192.168.1.20', true],
        ['64:ff9b::c0a8:114', true],
        ['64:ff9b:1::8.8.8.8', true],
        ['2002:7f00:1::', true],
        ['2002:c0a8:114::1', true],
        ['::7f00:1', true],
        ['::192.168.1.20', true],
        ['64:ff9b::8c52:7003', false],
        ['64:ff9b::140.82.112.3', false],
        ['2002:808:808::1', false],
        ['::808:808', false],
        ['8.8.8.8', false],
        ['172.32.0.1', false],
        ['140.82.112.3', false],
        ['2606:4700::1111', false],
        ['::ffff:8.8.8.8', false],
    ])('%s: %s', (ip, want) => {
        expect(isPrivateAddress(ip)).toBe(want);
    });

    it('throws on something that is not an address', () => {
        expect(() => isPrivateAddress('example.com')).toThrow(/not an IP address/);
    });
});

describe('privateHostProblem', () => {
    it.each([
        ['github.com', null],
        ['objects.githubusercontent.com', null],
        ['140.82.112.3', null],
        ['[2606:4700::1111]', null],
        ['192.168.1.1', /local network address/],
        ['[::1]', /local network address/],
        ['localhost', /this machine/],
        ['api.localhost', /this machine/],
        ['router.local', /local network name/],
        ['nas', /local network name/],
        /* review 2026-12-14: a trailing dot names the same host */
        ['localhost.', /this machine/],
        ['nas.', /local network name/],
    ])('%s', (host, want) => {
        const problem = privateHostProblem(host);
        if (want === null) expect(problem).toBeNull();
        else expect(problem).toMatch(want);
    });
});

describe('publicOnlyFetch', () => {
    const ok = () => Promise.resolve(new Response('ok'));

    it('refuses a name that resolves to a local address, without fetching', async () => {
        const fetched: string[] = [];
        const fetch = publicOnlyFetch(
            () => Promise.resolve(['140.82.112.3', '10.0.0.5']),
            url => {
                fetched.push(url);
                return ok();
            },
            1000,
        );
        await expect(fetch('https://evil.example/manifest.json')).rejects.toThrow(
            /evil\.example is on the local network \(10\.0\.0\.5\)/,
        );
        expect(fetched).toEqual([]);
    });

    it('fetches a public name without following redirects', async () => {
        const inits: RequestInit[] = [];
        const fetch = publicOnlyFetch(
            () => Promise.resolve(['140.82.112.3']),
            (_url, init) => {
                inits.push(init);
                return ok();
            },
            1000,
        );
        expect(await (await fetch('https://github.com/x')).text()).toBe('ok');
        expect(inits[0]?.redirect).toBe('manual');
        expect(inits[0]?.signal).toBeInstanceOf(AbortSignal);
    });

    it('checks an address literal without a lookup', async () => {
        const fetch = publicOnlyFetch(
            () => Promise.reject(new Error('no lookup expected')),
            ok,
            1000,
        );
        await expect(fetch('https://[::1]/x')).rejects.toThrow(/::1 is on the local network/);
    });
});
