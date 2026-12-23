import { describe, expect, it } from 'vitest';
import { addressKey, MessageBudget, SocketCounts } from './ws-limits.js';

describe('MessageBudget', () => {
    it('NETWORK-20: takes a burst, then refuses, then refills with the clock', () => {
        let nowMs = 1_000;
        const budget = new MessageBudget(() => nowMs, 3, 2);
        expect([budget.take(), budget.take(), budget.take(), budget.take()]).toEqual([
            true,
            true,
            true,
            false,
        ]);
        nowMs += 499; /* 0.998 of a message back: not yet one */
        expect(budget.take()).toBe(false);
        nowMs += 1; /* 0.5 s at 2 a second */
        expect(budget.take()).toBe(true);
        expect(budget.take()).toBe(false);
    });

    it('NETWORK-20: a quiet screen never holds more than the burst', () => {
        let nowMs = 0;
        const budget = new MessageBudget(() => nowMs, 3, 2);
        nowMs += 3_600_000;
        expect([budget.take(), budget.take(), budget.take(), budget.take()]).toEqual([
            true,
            true,
            true,
            false,
        ]);
    });
});

describe('SocketCounts', () => {
    it('NETWORK-21: refuses an address at its limit, and any address at the total', () => {
        const counts = new SocketCounts(2, 3);
        counts.open('10.0.0.2');
        counts.open('10.0.0.2');
        expect(counts.check('10.0.0.2')).toBe('address-full');
        expect(counts.check('10.0.0.3')).toBe('ok');
        counts.open('10.0.0.3');
        expect(counts.check('10.0.0.4')).toBe('total-full');
    });

    it('NETWORK-21: a socket counted out frees its place, once', () => {
        const counts = new SocketCounts(1, 2);
        const release = counts.open('10.0.0.2');
        counts.open('10.0.0.3');
        release();
        release();
        expect(counts.check('10.0.0.2')).toBe('ok');
        counts.open('10.0.0.2');
        /* a second release of the first would have freed a place held by another socket */
        expect(counts.check('10.0.0.4')).toBe('total-full');
    });

    it('NETWORK-21: an IPv4 address over IPv6 is the same device', () => {
        expect(addressKey('::ffff:192.168.1.20')).toBe('192.168.1.20');
        expect(addressKey('192.168.1.20')).toBe('192.168.1.20');
        expect(addressKey(undefined)).toBe('unknown');
    });
});
