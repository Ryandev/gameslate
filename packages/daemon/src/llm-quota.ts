import type { ServerLlmQuota } from '@gameslate/sdk';

/*
 * The Claude subscription usage window, read from Anthropic's `anthropic-ratelimit-unified-*`
 * response headers. Pure: the daemon keeps the current quota and replaces it with the result.
 */

const SECOND_MS = 1000;
/* A short-lived 429 (per-minute or concurrency) with no retry-after. */
const SHORT_BACKOFF_MS = 30_000;
/* A window rejection that names no reset time at all. */
const WINDOW_BACKOFF_MS = 60_000;
/* Never trust a retry-after shorter than this. */
const MIN_RETRY_AFTER_S = 5;
const WARNING_UTILIZATION = 0.85;

const finite = (raw: string | null): number | undefined =>
    raw !== null && Number.isFinite(Number(raw)) ? Number(raw) : undefined;

interface QuotaHeaders {
    unifiedStatus: string | undefined;
    claim: string | undefined;
    /** Fresh values from this response (undefined when absent or not a number). */
    u5h: number | undefined;
    r5hMs: number | undefined;
    u7d: number | undefined;
    r7dMs: number | undefined;
    resetUnifiedMs: number | undefined;
    retryAfterS: number | undefined;
}

function readQuotaHeaders(headers: Headers): QuotaHeaders {
    const seconds = (name: string) => {
        const v = finite(headers.get(name));
        return v === undefined ? undefined : v * SECOND_MS;
    };
    return {
        unifiedStatus: headers.get('anthropic-ratelimit-unified-status')?.trim(),
        claim: headers.get('anthropic-ratelimit-unified-representative-claim')?.trim(),
        u5h: finite(headers.get('anthropic-ratelimit-unified-5h-utilization')),
        r5hMs: seconds('anthropic-ratelimit-unified-5h-reset'),
        u7d: finite(headers.get('anthropic-ratelimit-unified-7d-utilization')),
        r7dMs: seconds('anthropic-ratelimit-unified-7d-reset'),
        resetUnifiedMs: seconds('anthropic-ratelimit-unified-reset'),
        retryAfterS: finite(headers.get('retry-after')),
    };
}

/** The window that ran out: as Anthropic names it, else whichever is spent. */
function limitingWindowOf(claim: string | undefined, u5h?: number, u7d?: number): string {
    if (claim === 'seven_day') return '7-day';
    if (claim === 'five_hour') return '5-hour';
    return (u7d ?? 0) >= 1 && (u5h ?? 0) < 1 ? '7-day' : '5-hour';
}

type UsageWindow = Pick<
    ServerLlmQuota,
    'utilization5h' | 'reset5hAt' | 'utilization7d' | 'reset7dAt'
>;

/* A header missing from this response keeps the last value we saw; absent stays absent. */
function mergeWindow(prev: ServerLlmQuota, h: QuotaHeaders): UsageWindow {
    const out: UsageWindow = {};
    const utilization5h = h.u5h ?? prev.utilization5h;
    const reset5hAt = h.r5hMs ?? prev.reset5hAt;
    const utilization7d = h.u7d ?? prev.utilization7d;
    const reset7dAt = h.r7dMs ?? prev.reset7dAt;
    if (utilization5h !== undefined) out.utilization5h = utilization5h;
    if (reset5hAt !== undefined) out.reset5hAt = reset5hAt;
    if (utilization7d !== undefined) out.utilization7d = utilization7d;
    if (reset7dAt !== undefined) out.reset7dAt = reset7dAt;
    return out;
}

interface Rejection {
    h: QuotaHeaders;
    headers: Headers;
    window: UsageWindow;
    limitingWindow: string;
    isWindowRejected: boolean;
    now: number;
}

/* Only a unified-window rejection means the 5h/7d allowance is spent. Any other 429 is
 * short-lived: back off by retry-after, never by the multi-hour window reset (which OAuth
 * responses carry even when the status is "allowed"). */
function blockedUntilFor({
    h,
    headers,
    window,
    limitingWindow,
    isWindowRejected,
    now,
}: Rejection): number {
    const retryAfterMs =
        h.retryAfterS === undefined
            ? undefined
            : now + Math.max(MIN_RETRY_AFTER_S, h.retryAfterS) * SECOND_MS;
    const sevenDay = limitingWindow === '7-day';
    /* The reset of the spent window, only if this response sent that header. */
    const sentReset =
        headers.get(`anthropic-ratelimit-unified-${sevenDay ? '7d' : '5h'}-reset`) !== null;
    const freshWindowReset = !sentReset
        ? undefined
        : sevenDay
          ? window.reset7dAt
          : window.reset5hAt;
    const blockedUntil = isWindowRejected
        ? (h.resetUnifiedMs ?? freshWindowReset ?? retryAfterMs ?? now + WINDOW_BACKOFF_MS)
        : (retryAfterMs ?? now + SHORT_BACKOFF_MS);
    return blockedUntil <= now ? now + SHORT_BACKOFF_MS : blockedUntil;
}

/**
 * The quota after one upstream response, or null when the response carries no quota information
 * (the current quota then stands).
 */
export function nextQuotaFromHeaders(
    prev: ServerLlmQuota,
    headers: Headers,
    httpStatus: number,
    now: number,
): ServerLlmQuota | null {
    const h = readQuotaHeaders(headers);
    const hasUtilization =
        headers.get('anthropic-ratelimit-unified-5h-utilization') !== null ||
        headers.get('anthropic-ratelimit-unified-7d-utilization') !== null;
    if (!h.unifiedStatus && !hasUtilization && httpStatus !== 429) return null;

    const window = mergeWindow(prev, h);
    const limitingWindow = limitingWindowOf(h.claim, window.utilization5h, window.utilization7d);
    const isWindowRejected = h.unifiedStatus === 'rejected';
    if (httpStatus === 429 || isWindowRejected) {
        return {
            status: 'rate_limited',
            ...window,
            blockedUntil: blockedUntilFor({
                h,
                headers,
                window,
                limitingWindow,
                isWindowRejected,
                now,
            }),
            limitingWindow: isWindowRejected ? limitingWindow : 'short-term',
            checkedAt: now,
        };
    }
    const isWarning =
        h.unifiedStatus === 'allowed_warning' ||
        (window.utilization5h ?? 0) >= WARNING_UTILIZATION ||
        (window.utilization7d ?? 0) >= WARNING_UTILIZATION;
    return { status: isWarning ? 'warning' : 'allowed', ...window, limitingWindow, checkedAt: now };
}
