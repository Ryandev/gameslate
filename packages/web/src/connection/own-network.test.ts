import { describe, expect, it } from 'vitest';
import { isOwnNetworkAddress, isOwnNetworkHost } from './own-network.js';

describe("the player's own network", () => {
    it.each([
        'localhost',
        '127.0.0.1',
        '10.1.2.3',
        '172.16.0.9',
        '172.31.255.1',
        '192.168.1.20',
        '169.254.3.4',
        '[::1]',
        '[fe80::1]',
        'gamingpc.local',
        'pc.example',
    ])('SETTINGS-34: %s is on it', host => {
        expect(isOwnNetworkHost(host, 'pc.example')).toBe(true);
    });

    it.each([
        '172.32.0.1',
        '8.8.8.8',
        '11.0.0.1',
        'api.openai.com',
        'proxy.example.net',
        '[2001:db8::1]',
        '',
    ])('SETTINGS-34: %s is not', host => {
        expect(isOwnNetworkHost(host, 'pc.example')).toBe(false);
    });

    it('SETTINGS-34: a whole address, or none', () => {
        expect(isOwnNetworkAddress('http://192.168.1.9:11434/v1', '')).toBe(true);
        expect(isOwnNetworkAddress('http://llm.example.net/v1', '')).toBe(false);
        expect(isOwnNetworkAddress('not a url', '')).toBe(false);
    });
});
