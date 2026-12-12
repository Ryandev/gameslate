/* Settings → Chat AI's usage: the provider's figures, the device's count, the limits and their
 * bars, and the cost OpenRouter reported (SETTINGS-11, 32, 33). */
import { useEffect, useState } from 'react';
import { AI_KIND_INFO, type AiEndpoint, type LlmSettings } from '../ai-settings.js';
import { replyCostLines } from '../llm-cost.js';
import { fetchProviderUsage, type FetchFn, type ProviderUsage } from '../llm-stream.js';
import {
    formatCount,
    limitStateLine,
    limitState,
    shareStatus,
    usageAsOf,
    usageLine,
    type UsageRecord,
} from '../llm-usage.js';

export interface UsageBlockProps {
    llmSettings: LlmSettings;
    onChangeLlmSettings: (next: LlmSettings) => void;
    aiUsage: UsageRecord;
    fetchFn: FetchFn;
    endpoint: AiEndpoint | null;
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

const parseLimit = (raw: string): number | undefined => {
    const n = Number(raw.replace(/[\s,]/g, ''));
    return raw.trim() && Number.isInteger(n) && n > 0 ? n : undefined;
};

/** SETTINGS-11: the provider's figures where it reports them, the device's count, and the limits. */
export function UsageBlock(props: UsageBlockProps) {
    const { llmSettings: s, onChangeLlmSettings: set, aiUsage } = props;
    const provider = useProviderUsage(props.endpoint, props.fetchFn);
    const now = new Date();
    const uncounted = usageAsOf(aiUsage, now).uncountedReplies;
    const hasLimit = s.tokensPerDay !== undefined || s.tokensPerMonth !== undefined;
    const state = limitState(aiUsage, s, now);
    const deviceLine = usageLine(aiUsage, now, {
        day: s.tokensPerDay !== undefined,
        month: s.tokensPerMonth !== undefined,
    });
    const limitField = (label: string, field: 'tokensPerDay' | 'tokensPerMonth') => (
        <label className="ai-field ai-limit">
            <span>{label}</span>
            <input
                className="fm-input"
                type="text"
                inputMode="numeric"
                placeholder="No limit"
                value={s[field]?.toString() ?? ''}
                onChange={e => set({ ...s, [field]: parseLimit(e.currentTarget.value) })}
            />
        </label>
    );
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
            <div className="ai-limits">
                {limitField('Daily limit (tokens)', 'tokensPerDay')}
                {limitField('Monthly limit (tokens)', 'tokensPerMonth')}
            </div>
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
