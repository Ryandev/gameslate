import { describe, expect, it } from 'vitest';
import {
    addressKey,
    MAX_BUFFERED_BYTES,
    MAX_SOCKETS_PER_ADDRESS,
    MAX_SOCKETS_TOTAL,
    MAX_UNPAIRED_SOCKETS,
    MESSAGE_BURST,
    MESSAGES_PER_SECOND,
    MessageBudget,
    REFUSAL_NOTICE_EVERY_MS,
    SocketCounts,
    type SocketLimits,
} from './ws-limits.js';

const limits = (over: Partial<SocketLimits>): SocketLimits => ({
    perAddress: 1e9,
    unpaired: 1e9,
    total: 1e9,
    ...over,
});

/* the daemon's own numbers, written down: a change to one is a decision (docs/specs/network-access.md) */
describe('the numbers', () => {
    it('NETWORK-20, NETWORK-21, NETWORK-24: the budget, the sockets and the queue are as the spec says', () => {
        expect(MESSAGE_BURST).toBe(50);
        expect(MESSAGES_PER_SECOND).toBe(25);
        expect(MAX_SOCKETS_PER_ADDRESS).toBe(20);
        expect(MAX_UNPAIRED_SOCKETS).toBe(60);
        expect(MAX_SOCKETS_TOTAL).toBe(100);
        expect(MAX_BUFFERED_BYTES).toBe(4 * 1024 * 1024);
    });

    it('NETWORK-20: a budget made with no numbers takes 50, then 25 a second', () => {
        let nowMs = 0;
        const budget = new MessageBudget(() => nowMs);
        const taken = (): number => {
            let n = 0;
            while (budget.take() && n < 1000) n += 1;
            return n;
        };
        expect(taken()).toBe(50);
        nowMs += 1000;
        expect(taken()).toBe(25);
    });

    it('NETWORK-21: counts made with no numbers refuse at 20 an address, 60 unpaired, 100 in all', () => {
        const counts = new SocketCounts();
        for (let i = 0; i < 20; i++) counts.open('10.0.0.2', 'pc');
        expect(counts.check('10.0.0.2', 'pc')).toBe('address-full');
        expect(counts.check('10.0.0.3', 'pc')).toBe('ok');
        for (let i = 0; i < 60; i++) counts.open(`10.0.1.${i}`, 'unpaired');
        expect(counts.check('10.0.2.1', 'unpaired')).toBe('unpaired-full');
        expect(counts.check('10.0.2.1', 'paired')).toBe('ok');
        for (let i = 0; i < 20; i++) counts.open(`10.0.3.${i}`, 'paired');
        expect(counts.check('10.0.4.1', 'paired')).toBe('total-full');
        expect(counts.check('10.0.4.1', 'pc')).toBe('total-full');
    });
});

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
        const counts = new SocketCounts(limits({ perAddress: 2, total: 3 }));
        counts.open('10.0.0.2', 'paired');
        counts.open('10.0.0.2', 'paired');
        expect(counts.check('10.0.0.2', 'paired')).toBe('address-full');
        expect(counts.check('10.0.0.3', 'paired')).toBe('ok');
        counts.open('10.0.0.3', 'paired');
        expect(counts.check('10.0.0.4', 'paired')).toBe('total-full');
    });

    it('NETWORK-21: a socket counted out frees its place, once', () => {
        const counts = new SocketCounts(limits({ perAddress: 1, total: 2 }));
        const release = counts.open('10.0.0.2', 'paired');
        counts.open('10.0.0.3', 'paired');
        release();
        release();
        expect(counts.check('10.0.0.2', 'paired')).toBe('ok');
        counts.open('10.0.0.2', 'paired');
        /* a second release of the first would have freed a place held by another socket */
        expect(counts.check('10.0.0.4', 'paired')).toBe('total-full');
    });

    it('NETWORK-21: unpaired sockets fill a share of their own, and the PC and a paired device still open', () => {
        const counts = new SocketCounts(limits({ unpaired: 2, total: 4 }));
        const release = counts.open('10.0.0.2', 'unpaired');
        counts.open('10.0.0.3', 'unpaired');
        expect(counts.check('10.0.0.4', 'unpaired')).toBe('unpaired-full');
        expect(counts.check('10.0.0.4', 'paired')).toBe('ok');
        expect(counts.check('127.0.0.1', 'pc')).toBe('ok');
        /* the share is held by sockets of the unpaired kind only, and frees with them */
        counts.open('10.0.0.5', 'paired');
        expect(counts.check('10.0.0.4', 'unpaired')).toBe('unpaired-full');
        release();
        expect(counts.check('10.0.0.4', 'unpaired')).toBe('ok');
        /* but the whole is still the whole */
        counts.open('10.0.0.6', 'pc');
        counts.open('10.0.0.7', 'paired');
        expect(counts.check('10.0.0.4', 'unpaired')).toBe('total-full');
    });

    it('NETWORK-21: an IPv4 address over IPv6 is the same device', () => {
        expect(addressKey('::ffff:192.168.1.20')).toBe('192.168.1.20');
        expect(addressKey('192.168.1.20')).toBe('192.168.1.20');
        expect(addressKey(undefined)).toBe('unknown');
    });

    it('NETWORK-21: a refusal is said in the log once a minute, with its reason', () => {
        let nowMs = 5_000;
        const lines: string[] = [];
        const counts = new SocketCounts(limits({}), {
            warn: line => lines.push(line),
            now: () => nowMs,
        });
        counts.noteRefused('total-full');
        counts.noteRefused('unpaired-full');
        nowMs += REFUSAL_NOTICE_EVERY_MS - 1;
        counts.noteRefused('address-full');
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain('too many open screens');
        nowMs += 1;
        counts.noteRefused('unpaired-full');
        expect(lines).toHaveLength(2);
        expect(lines[1]).toContain('unpaired');
    });
});
