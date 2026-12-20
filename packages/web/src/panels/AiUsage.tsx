/* Settings → Chat AI's usage: the provider's figures, the device's count, the limits and their
 * bars, and the cost OpenRouter reported (SETTINGS-11, 32, 33). */
import { useEffect, useState } from 'react';
import type { ModelPrice } from '../ai/ai-prices.js';
import type { ChatOptions } from '../settings/appConfig.js';
import {
    AI_KIND_INFO,
    hasNeededLimit,
    limitExempt,
    type AiEndpoint,
    type LlmSettings,
} from '../ai/ai-settings.js';
import { estimateMix, limitEstimateLine, lookUpPrice } from '../ai/llm-estimate.js';
import { replyCostLines } from '../ai/llm-cost.js';
import { fetchProviderUsage, type FetchFn, type ProviderUsage } from '../ai/llm-stream.js';
import {
    formatCount,
    limitStateLine,
    limitState,
    shareStatus,
    usageAsOf,
    usageLine,
    type LimitPeriod,
    type UsageRecord,
} from '../ai/llm-usage.js';

export interface UsageBlockProps {
    llmSettings: LlmSettings;
    onChangeLlmSettings: (next: LlmSettings) => void;
    aiUsage: UsageRecord;
    fetchFn: FetchFn;
    endpoint: AiEndpoint | null;
    /** OpenRouter's model list's prices; undefined while the list hasn't loaded (SETTINGS-37) */
    listPrices?: Readonly<Record<string, ModelPrice>>;
    /** Fast AI responses, whose cheaper model the estimate mentions (SETTINGS-37) */
    chatOptions: ChatOptions;
    /** the PC's host name: a local server there needs no limit (SETTINGS-34) */
    pageHost?: string;
}

/** The provider's own usage figures for the settled key and address (SETTINGS-11). */
function useProviderUsage(endpoint: AiEndpoint | null, fetchFn: FetchFn): ProviderUsage | null {
    const [usage, setUsage] = useState<ProviderUsage | null>(null);
    useEffect(() => {
        setUsage(null);
        if (!endpoint || AI_KIND_INFO[endpoint.kind].usage === 'device') return undefined;
        let live = true;
        void fetchProviderUsage(endpoint, fetchFn).then(u => {
            if (live) setUsage(u);
        });
        return () => {
            live = false;
        };
    }, [endpoint, fetchFn]);
    return usage;
}

const STATUS_CLASS = { ok: '', near: ' is-warn', reached: ' is-limited' } as const;

/** SETTINGS-32: a figure against its limit, the amounts in words beside the bar. */
function UsageBar(props: {
    label: string;
    used: number;
    limit: number;
    words: string;
    valueText: string;
}) {
    const { used, limit } = props;
    const shown = Math.min(used, limit);
    /* a limit of 0 allows nothing: the bar is full, and reached */
    const fullShare = limit > 0 ? shown / limit : 1;
    return (
        <div className="ai-usage-bar">
            <p className="ai-usage-line">{props.words}</p>
            <div
                className={`ai-meter${STATUS_CLASS[shareStatus(used, limit)]}`}
                role="meter"
                aria-label={props.label}
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-valuenow={shown}
                aria-valuetext={props.valueText}
            >
                <div className="ai-meter-fill" style={{ width: `${fullShare * 100}%` }} />
            </div>
        </div>
    );
}

/** The device's count against each limit set: a bar per limit, none without one. */
function DeviceBars(props: { aiUsage: UsageRecord; settings: LlmSettings; now: Date }) {
    const cur = usageAsOf(props.aiUsage, props.now);
    const { tokensPerDay: day, tokensPerMonth: month } = props.settings;
    const amounts = (used: number, limit: number) =>
        `${formatCount(used)} of ${formatCount(limit)} tokens`;
    return (
        <>
            {day !== undefined && (
                <UsageBar
                    label="Today's tokens against the daily limit"
                    used={cur.dayTokens}
                    limit={day}
                    words={`Today: ${amounts(cur.dayTokens, day)}`}
                    valueText={amounts(cur.dayTokens, day)}
                />
            )}
            {month !== undefined && (
                <UsageBar
                    label="This month's tokens against the monthly limit"
                    used={cur.monthTokens}
                    limit={month}
                    words={`This month: ${amounts(cur.monthTokens, month)}`}
                    valueText={amounts(cur.monthTokens, month)}
                />
            )}
        </>
    );
}

function ProviderFigures(props: { provider: ProviderUsage | null }) {
    const { provider } = props;
    if (provider?.kind === 'unavailable') {
        return <p className="ai-usage-line">Usage from the AI unavailable: {provider.reason}</p>;
    }
    if (provider?.kind !== 'reported') return null;
    const { meter } = provider;
    return (
        <>
            {provider.text !== null && <p className="ai-usage-line">{provider.text}</p>}
            {meter && (
                <UsageBar
                    label={meter.label}
                    used={meter.used}
                    limit={meter.limit}
                    words={meter.text}
                    valueText={meter.text}
                />
            )}
        </>
    );
}

/** SETTINGS-33: what OpenRouter said this device's replies cost. */
function CostLines(props: UsageBlockProps & { now: Date }) {
    if (!AI_KIND_INFO[props.llmSettings.kind].replyCost) return null;
    const lines = replyCostLines(props.aiUsage, props.now);
    return (
        <div className="ai-cost">
            {lines.map(line => (
                <p key={line} className="ai-usage-line">
                    {line}
                </p>
            ))}
        </div>
    );
}

/** What a limit field holds: nothing chosen, a limit, or something that isn't one. */
export type LimitInput =
    { kind: 'empty' } | { kind: 'limit'; tokens: number } | { kind: 'refused' };

/** SETTINGS-35: a whole number of tokens above 0 (spaces and commas allowed); empty is "not
 * chosen", never "unlimited"; anything else is refused. */
export function parseLimitInput(raw: string): LimitInput {
    const text = raw.replace(/[\s,]/g, '');
    if (!text) return { kind: 'empty' };
    if (!/^\d+$/.test(text)) return { kind: 'refused' };
    const n = Number(text);
    return Number.isSafeInteger(n) && n > 0 ? { kind: 'limit', tokens: n } : { kind: 'refused' };
}

const tokensOf = (input: LimitInput) => (input.kind === 'limit' ? input.tokens : undefined);
const REFUSED_WORDS = 'A limit is a whole number of tokens, more than 0.';

/** One limit field: what's typed stays as typed, and only a valid limit reaches the settings. */
function LimitField(props: {
    label: string;
    value: number | undefined;
    required: boolean;
    placeholder: string;
    estimate: string | null;
    onChange: (tokens: number | undefined) => void;
}) {
    const [draft, setDraft] = useState(props.value?.toString() ?? '');
    const input = parseLimitInput(draft);
    const { value } = props;
    /* a change from elsewhere (another type keeps the limits) shows in the field */
    useEffect(() => {
        setDraft(prev =>
            tokensOf(parseLimitInput(prev)) === value ? prev : (value?.toString() ?? ''),
        );
    }, [value]);
    const refused = input.kind === 'refused';
    return (
        <label className="ai-field ai-limit">
            <span>{props.label}</span>
            <input
                className="fm-input"
                type="text"
                inputMode="numeric"
                placeholder={props.placeholder}
                aria-required={props.required}
                aria-invalid={refused}
                value={draft}
                onChange={e => {
                    setDraft(e.currentTarget.value);
                    props.onChange(tokensOf(parseLimitInput(e.currentTarget.value)));
                }}
            />
            {refused && <span className="ai-field-note is-error">{REFUSED_WORDS}</span>}
            {!refused && props.estimate && <span className="ai-field-note">{props.estimate}</span>}
        </label>
    );
}

/* why a limit is wanted, or why none is: one line above the fields */
function LimitNote(props: { settings: LlmSettings; exempt: boolean; required: boolean }) {
    const info = AI_KIND_INFO[props.settings.kind];
    if (props.exempt) return <p className="ai-usage-line">No limit needed. {info.noCharge}</p>;
    if (!props.required) return null;
    /* a "local" server off the home network may be a paid proxy (SETTINGS-34) */
    const offNetwork =
        info.noCharge !== undefined
            ? "This address isn't on your own machine or network, so it may charge. "
            : '';
    return (
        <p className="ai-usage-line is-quiet" role="status">
            {offNetwork}One limit is enough, daily or monthly: chat sends nothing until one is set.
        </p>
    );
}

/** SETTINGS-34–39: the daily and monthly limits, required where the AI may charge, each with
 * its estimate in dollars. */
function LimitFields(props: UsageBlockProps & { now: Date }) {
    const { llmSettings: s, onChangeLlmSettings: set, pageHost } = props;
    const info = AI_KIND_INFO[s.kind];
    const exempt = limitExempt(s, pageHost);
    const required = !hasNeededLimit(s, pageHost);
    const lookup = lookUpPrice(s, props.listPrices, props.now, pageHost);
    const mix = estimateMix(props.aiUsage);
    const fastModel = props.chatOptions.fastMode ? info.fastModel : undefined;
    const field = (label: string, key: 'tokensPerDay' | 'tokensPerMonth', period: LimitPeriod) => (
        <LimitField
            label={label}
            value={s[key]}
            required={required}
            placeholder={exempt ? 'No limit' : 'Not chosen'}
            estimate={limitEstimateLine(s, { period, limit: s[key], fastModel }, lookup, mix)}
            onChange={tokens => set({ ...s, [key]: tokens })}
        />
    );
    return (
        <>
            <LimitNote settings={s} exempt={exempt} required={required} />
            <div className="ai-limits">
                {field('Daily limit (tokens)', 'tokensPerDay', 'day')}
                {field('Monthly limit (tokens)', 'tokensPerMonth', 'month')}
            </div>
        </>
    );
}

/** SETTINGS-11: the provider's figures where it reports them, the device's count, and the limits. */
export function UsageBlock(props: UsageBlockProps) {
    const { llmSettings: s, aiUsage } = props;
    const provider = useProviderUsage(props.endpoint, props.fetchFn);
    const now = new Date();
    const { uncountedReplies: uncounted, monthEstimatedTokens: estimated } = usageAsOf(
        aiUsage,
        now,
    );
    const hasLimit = s.tokensPerDay !== undefined || s.tokensPerMonth !== undefined;
    const state = limitState(aiUsage, s, now);
    const deviceLine = usageLine(aiUsage, now, {
        day: s.tokensPerDay !== undefined,
        month: s.tokensPerMonth !== undefined,
    });
    return (
        <div className="ai-usage settings-plate">
            <ProviderFigures provider={provider} />
            {deviceLine !== null && <p className="ai-usage-line">{deviceLine}</p>}
            <DeviceBars aiUsage={aiUsage} settings={s} now={now} />
            <CostLines {...props} now={now} />
            {state.status !== 'ok' && (
                <p
                    className={`ai-usage-line ${state.status === 'reached' ? 'is-limited' : 'is-warn'}`}
                >
                    {limitStateLine(state)}
                </p>
            )}
            <LimitFields {...props} now={now} />
            {estimated > 0 && (
                <p className="ai-usage-line">
                    {formatCount(estimated)} tokens this month are estimated from the text&apos;s
                    length (about 4 characters a token): the AI didn&apos;t say their size.
                </p>
            )}
            {hasLimit && uncounted > 0 && (
                <p className="ai-usage-line is-warn">
                    {uncounted === 1 ? '1 reply' : `${uncounted} replies`} this month came without a
                    token count, so the limits couldn&apos;t count {uncounted === 1 ? 'it' : 'them'}
                    .
                </p>
            )}
        </div>
    );
}
