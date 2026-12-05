import type { ServerLlmQuota } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { nextQuotaFromHeaders } from './llm-quota.js';

const NOW = 1_000_000;
const UNKNOWN: ServerLlmQuota = { status: 'unknown' };
const h = (fields: Record<string, string>) =>
    new Headers(
        Object.fromEntries(
            Object.entries(fields).map(([k, v]) => [
                k === 'retry-after' ? k : `anthropic-ratelimit-unified-${k}`,
                v,
            ]),
        ),
    );

describe('nextQuotaFromHeaders', () => {
    it('a response with no quota headers leaves the quota alone', () => {
        expect(nextQuotaFromHeaders(UNKNOWN, new Headers(), 200, NOW)).toBeNull();
    });

    it('allowed, with utilization and resets in ms', () => {
        expect(
            nextQuotaFromHeaders(
                UNKNOWN,
                h({
                    status: 'allowed',
                    '5h-utilization': '0.4',
                    '5h-reset': '2000',
                    '7d-utilization': '0.2',
                }),
                200,
                NOW,
            ),
        ).toEqual({
            status: 'allowed',
            utilization5h: 0.4,
            reset5hAt: 2_000_000,
            utilization7d: 0.2,
            limitingWindow: '5-hour',
            checkedAt: NOW,
        });
    });

    it.each([
        ['allowed_warning status', { status: 'allowed_warning' }],
        ['5h at 85%', { status: 'allowed', '5h-utilization': '0.85' }],
        ['7d at 90%', { status: 'allowed', '7d-utilization': '0.9' }],
    ])('warns on %s', (_name, fields) => {
        expect(nextQuotaFromHeaders(UNKNOWN, h(fields), 200, NOW)?.status).toBe('warning');
    });

    it('a header missing from this response keeps the last value seen', () => {
        const prev: ServerLlmQuota = { status: 'allowed', utilization7d: 0.5, reset7dAt: 42 };
        expect(nextQuotaFromHeaders(prev, h({ '5h-utilization': '0.1' }), 200, NOW)).toMatchObject({
            utilization5h: 0.1,
            utilization7d: 0.5,
            reset7dAt: 42,
        });
    });

    it('a window rejection blocks until the unified reset and names the window', () => {
        expect(
            nextQuotaFromHeaders(
                UNKNOWN,
                h({ status: 'rejected', 'representative-claim': 'seven_day', reset: '5000' }),
                429,
                NOW,
            ),
        ).toMatchObject({
            status: 'rate_limited',
            blockedUntil: 5_000_000,
            limitingWindow: '7-day',
        });
    });

    it('without a unified reset, a window rejection uses the spent window reset', () => {
        const q = nextQuotaFromHeaders(
            UNKNOWN,
            h({ status: 'rejected', '5h-utilization': '1.0', '5h-reset': '3000' }),
            200,
            NOW,
        );
        expect(q).toMatchObject({ blockedUntil: 3_000_000, limitingWindow: '5-hour' });
    });

    it('infers the 7-day window when only it is spent', () => {
        const q = nextQuotaFromHeaders(
            UNKNOWN,
            h({ status: 'rejected', '5h-utilization': '0.3', '7d-utilization': '1.0' }),
            200,
            NOW,
        );
        expect(q?.limitingWindow).toBe('7-day');
        expect(q?.blockedUntil).toBe(NOW + 60_000);
    });

    /* Regression guard from the original: OAuth responses carry the multi-hour window reset even
     * when allowed, so a per-minute 429 must not block for hours. */
    it('a non-window 429 backs off by retry-after (min 5 s), never by the window reset', () => {
        const q = nextQuotaFromHeaders(
            UNKNOWN,
            h({ status: 'allowed', '5h-reset': '999999', 'retry-after': '2' }),
            429,
            NOW,
        );
        expect(q).toMatchObject({
            status: 'rate_limited',
            blockedUntil: NOW + 5_000,
            limitingWindow: 'short-term',
        });
    });

    it('a 429 with nothing else backs off 30 s', () => {
        expect(nextQuotaFromHeaders(UNKNOWN, new Headers(), 429, NOW)?.blockedUntil).toBe(
            NOW + 30_000,
        );
    });

    it('a reset already in the past still blocks for 30 s', () => {
        const q = nextQuotaFromHeaders(UNKNOWN, h({ status: 'rejected', reset: '1' }), 429, NOW);
        expect(q?.blockedUntil).toBe(NOW + 30_000);
    });
});
