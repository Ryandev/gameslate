import { z } from 'zod';
import type { LlmSettings } from './ai-settings.js';
import type { TokenUsage } from './ai-protocols.js';

/*
 * The device's own count of the tokens chat used, per day and month (SETTINGS-11): each reply's
 * usage as the provider reported it in the stream. Kept in localStorage beside the settings; the
 * player's limits (required for a type that charges, SETTINGS-34) are checked against it
 * before every request.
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
     * What the provider said replies cost, in credits, and the tokens of those replies
     * (SETTINGS-33). A record stored before these existed has no reported cost, so zero is its
     * true value: its tokens show as left out of the cost, never priced by a guess.
     */
    dayCostCredits: z.number().nonnegative().default(0),
    monthCostCredits: z.number().nonnegative().default(0),
    dayCostedTokens: z.number().nonnegative().default(0),
    monthCostedTokens: z.number().nonnegative().default(0),
    /*
     * The input and output tokens of every reply that reported both, never reset: this device's
     * own mix, for the dollar estimate beside a limit (SETTINGS-39). A record stored before
     * these existed has none, so the estimate states its assumption until replies add up.
     */
    /* tokens counted from a reply's text because the AI reported no size (SETTINGS-11): part of
     * the day's and month's counts, said to be estimated */
    dayEstimatedTokens: z.number().nonnegative().default(0),
    monthEstimatedTokens: z.number().nonnegative().default(0),
    mixInputTokens: z.number().nonnegative().default(0),
    mixOutputTokens: z.number().nonnegative().default(0),
    mixReplies: z.number().int().nonnegative().default(0),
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
    dayCostCredits: 0,
    monthCostCredits: 0,
    dayCostedTokens: 0,
    monthCostedTokens: 0,
    dayEstimatedTokens: 0,
    monthEstimatedTokens: 0,
    mixInputTokens: 0,
    mixOutputTokens: 0,
    mixReplies: 0,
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
        dayCostCredits: sameDay ? rec.dayCostCredits : 0,
        monthCostCredits: sameMonth ? rec.monthCostCredits : 0,
        dayCostedTokens: sameDay ? rec.dayCostedTokens : 0,
        monthCostedTokens: sameMonth ? rec.monthCostedTokens : 0,
        dayEstimatedTokens: sameDay ? rec.dayEstimatedTokens : 0,
        monthEstimatedTokens: sameMonth ? rec.monthEstimatedTokens : 0,
        mixInputTokens: rec.mixInputTokens,
        mixOutputTokens: rec.mixOutputTokens,
        mixReplies: rec.mixReplies,
    };
}

/* a reply's share of input and output, where it said both */
function withMix(rec: UsageRecord, usage: Partial<TokenUsage>): UsageRecord {
    const { inputTokens, outputTokens } = usage;
    if (inputTokens === undefined || outputTokens === undefined) return rec;
    return {
        ...rec,
        mixInputTokens: rec.mixInputTokens + inputTokens,
        mixOutputTokens: rec.mixOutputTokens + outputTokens,
        mixReplies: rec.mixReplies + 1,
    };
}

/** How a reply ended, beside what it reported. */
export interface ReplyEnd {
    /** the stream ran to its end: only then does the reply's split count toward the mix
     * (SETTINGS-39; a stopped Anthropic reply reports output 1 from its start) */
    completed: boolean;
    /** for a type that charges, the reply's size from its text, used when the AI reported
     * none, so the limit still counts it (SETTINGS-11) */
    estimatedTokens?: number;
}

/* a reply with no usage: counted from its text where that was estimated, else uncounted */
function addUnreported(cur: UsageRecord, estimated: number | undefined): UsageRecord {
    if (!estimated) return { ...cur, uncountedReplies: cur.uncountedReplies + 1 };
    return {
        ...cur,
        dayTokens: cur.dayTokens + estimated,
        monthTokens: cur.monthTokens + estimated,
        dayEstimatedTokens: cur.dayEstimatedTokens + estimated,
        monthEstimatedTokens: cur.monthEstimatedTokens + estimated,
    };
}

/** One reply added: its tokens; its estimate or one more uncounted reply when the provider
 * reported none; its cost too, when the provider said it. */
export function addReplyUsage(
    rec: UsageRecord,
    usage: Partial<TokenUsage> | null,
    now: Date,
    end: ReplyEnd = { completed: true },
): UsageRecord {
    const cur = usageAsOf(rec, now);
    const tokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);
    if (!usage || tokens === 0) return addUnreported(cur, end.estimatedTokens);
    const counted = {
        ...(end.completed ? withMix(cur, usage) : cur),
        dayTokens: cur.dayTokens + tokens,
        monthTokens: cur.monthTokens + tokens,
    };
    const cost = usage.costCredits;
    if (cost === undefined) return counted;
    return {
        ...counted,
        dayCostCredits: cur.dayCostCredits + cost,
        monthCostCredits: cur.monthCostCredits + cost,
        dayCostedTokens: cur.dayCostedTokens + tokens,
        monthCostedTokens: cur.monthCostedTokens + tokens,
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

/** Settings' line for a limit near or reached: the state and what happens, no figures (the bar
 * shows them, SETTINGS-32); null below one. */
export function limitStateLine(state: LimitState): string | null {
    if (state.status === 'ok') return null;
    if (state.status === 'near')
        return `Nearly at ${periodWord(state.period)} limit on this device.`;
    const which = state.period === 'day' ? "Today's" : "This month's";
    return `${which} limit reached: chat is stopped until ${resetWord(state.period)}.`;
}

/**
 * The count as Settings shows it, for the periods without a limit: a period with one is counted
 * in its bar's words instead (SETTINGS-32). Null when both have one.
 */
export function usageLine(
    rec: UsageRecord,
    now: Date,
    limited: { day: boolean; month: boolean } = { day: false, month: false },
): string | null {
    const cur = usageAsOf(rec, now);
    /* with a limit set, Settings warns of uncounted replies on a line of its own */
    const short =
        cur.uncountedReplies > 0 && !limited.day && !limited.month
            ? ` (${cur.uncountedReplies} ${cur.uncountedReplies === 1 ? 'reply' : 'replies'} not counted: the AI didn't say its size)`
            : '';
    const periods = [
        ...(limited.day ? [] : [`${formatCount(cur.dayTokens)} tokens today`]),
        ...(limited.month
            ? []
            : [`${formatCount(cur.monthTokens)}${limited.day ? ' tokens' : ''} this month`]),
    ];
    if (periods.length === 0) return null;
    return `This device: ${periods.join(', ')}${short}`;
}
