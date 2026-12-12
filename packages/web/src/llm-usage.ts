import { z } from 'zod';
import type { LlmSettings } from './ai-settings.js';
import type { TokenUsage } from './ai-protocols.js';

/*
 * The device's own count of the tokens chat used, per day and month (SETTINGS-11): each reply's
 * usage as the provider reported it in the stream. Kept in localStorage beside the settings; the
 * player's optional limits are checked against it before every request.
 */

export const AI_USAGE_KEY = 'gameslate.aiUsage';

export const UsageRecordSchema = z.object({
    day: z.string(),
    dayTokens: z.number().nonnegative(),
    month: z.string(),
    monthTokens: z.number().nonnegative(),
    /** replies this month whose provider reported no usage: the count is short by them */
    uncountedReplies: z.number().int().nonnegative(),
    /*
     * The part of each count from replies that gave input and output apart (SETTINGS-33), for
     * the cost estimate. A record stored before these existed has none of its tokens split, so
     * zero is its true value: its tokens are left out of the estimate, not guessed.
     */
    dayInputTokens: z.number().nonnegative().default(0),
    dayOutputTokens: z.number().nonnegative().default(0),
    monthInputTokens: z.number().nonnegative().default(0),
    monthOutputTokens: z.number().nonnegative().default(0),
});
export type UsageRecord = z.infer<typeof UsageRecordSchema>;

/** At this share of a limit, chat warns. */
export const NEAR_LIMIT_SHARE = 0.9;

const pad = (n: number) => String(n).padStart(2, '0');
/* local calendar days and months: the player's own "today" */
export const dayKey = (now: Date) =>
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
export const monthKey = (now: Date) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;

export const emptyUsage = (now: Date): UsageRecord => ({
    day: dayKey(now),
    dayTokens: 0,
    month: monthKey(now),
    monthTokens: 0,
    uncountedReplies: 0,
    dayInputTokens: 0,
    dayOutputTokens: 0,
    monthInputTokens: 0,
    monthOutputTokens: 0,
});

export type ShareStatus = 'ok' | 'near' | 'reached';

/** Where a figure stands against its limit: chat warns from NEAR_LIMIT_SHARE of it. */
export function shareStatus(used: number, limit: number): ShareStatus {
    if (used >= limit) return 'reached';
    return used >= limit * NEAR_LIMIT_SHARE ? 'near' : 'ok';
}

/** The record as of `now`: a new day or month starts its count at zero. */
export function usageAsOf(rec: UsageRecord, now: Date): UsageRecord {
    const sameDay = rec.day === dayKey(now);
    const sameMonth = rec.month === monthKey(now);
    return {
        day: dayKey(now),
        dayTokens: sameDay ? rec.dayTokens : 0,
        month: monthKey(now),
        monthTokens: sameMonth ? rec.monthTokens : 0,
        uncountedReplies: sameMonth ? rec.uncountedReplies : 0,
        dayInputTokens: sameDay ? rec.dayInputTokens : 0,
        dayOutputTokens: sameDay ? rec.dayOutputTokens : 0,
        monthInputTokens: sameMonth ? rec.monthInputTokens : 0,
        monthOutputTokens: sameMonth ? rec.monthOutputTokens : 0,
    };
}

/** One reply added: its tokens, or one more uncounted reply when the provider reported none; split
 * into input and output only when the reply gave both. */
export function addReplyUsage(
    rec: UsageRecord,
    usage: Partial<TokenUsage> | null,
    now: Date,
): UsageRecord {
    const cur = usageAsOf(rec, now);
    const tokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);
    if (!usage || tokens === 0) return { ...cur, uncountedReplies: cur.uncountedReplies + 1 };
    const counted = {
        ...cur,
        dayTokens: cur.dayTokens + tokens,
        monthTokens: cur.monthTokens + tokens,
    };
    const { inputTokens: input, outputTokens: output } = usage;
    if (input === undefined || output === undefined) return counted;
    return {
        ...counted,
        dayInputTokens: cur.dayInputTokens + input,
        dayOutputTokens: cur.dayOutputTokens + output,
        monthInputTokens: cur.monthInputTokens + input,
        monthOutputTokens: cur.monthOutputTokens + output,
    };
}

export type LimitPeriod = 'day' | 'month';
export type LimitState =
    | { status: 'ok' }
    | { status: 'near' | 'reached'; period: LimitPeriod; used: number; limit: number };

/** Where the count stands against the player's limits: the reached one first, then a near one. */
export function limitState(
    rec: UsageRecord,
    limits: Pick<LlmSettings, 'tokensPerDay' | 'tokensPerMonth'>,
    now: Date,
): LimitState {
    const cur = usageAsOf(rec, now);
    const checks: Array<{ period: LimitPeriod; used: number; limit: number | undefined }> = [
        { period: 'day', used: cur.dayTokens, limit: limits.tokensPerDay },
        { period: 'month', used: cur.monthTokens, limit: limits.tokensPerMonth },
    ];
    const set = checks.flatMap(c => (c.limit ? [{ ...c, limit: c.limit }] : []));
    const reached = set.find(c => shareStatus(c.used, c.limit) === 'reached');
    if (reached) return { status: 'reached', ...reached };
    const near = set.find(c => shareStatus(c.used, c.limit) === 'near');
    if (near) return { status: 'near', ...near };
    return { status: 'ok' };
}

export const formatCount = (n: number) => n.toLocaleString('en-GB');
const periodWord = (p: LimitPeriod) => (p === 'day' ? "today's" : "this month's");
const resetWord = (p: LimitPeriod) => (p === 'day' ? 'tomorrow' : 'next month');

/** What chat says at a limit, in the player's words; null below one. */
export function limitMessage(state: LimitState): string | null {
    if (state.status === 'ok') return null;
    const amounts = `${formatCount(state.used)} of ${formatCount(state.limit)} tokens`;
    if (state.status === 'reached') {
        return `Chat has stopped: this device reached ${periodWord(state.period)} limit (${amounts}). It starts again ${resetWord(state.period)}, or raise the limit in Settings → Chat AI.`;
    }
    return `Nearly at ${periodWord(state.period)} limit on this device: ${amounts} used.`;
}

/** The count as Settings shows it. */
export function usageLine(rec: UsageRecord, now: Date): string {
    const cur = usageAsOf(rec, now);
    const short =
        cur.uncountedReplies > 0
            ? ` (${cur.uncountedReplies} ${cur.uncountedReplies === 1 ? 'reply' : 'replies'} not counted: the AI didn't say its size)`
            : '';
    return `This device: ${formatCount(cur.dayTokens)} tokens today, ${formatCount(cur.monthTokens)} this month${short}`;
}
