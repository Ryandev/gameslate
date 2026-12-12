/* Settings → Chat AI: which AI this device's chat talks to, straight from the browser. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatOptions } from '../appConfig.js';
import {
    AI_KIND_INFO,
    AI_KINDS,
    endpointId,
    hasNeededKey,
    keyFieldValue,
    settingsProblem,
    switchKind,
    withApiKey,
    type AiEndpoint,
    type AiKind,
    type LlmSettings,
} from '../ai-settings.js';
import {
    fetchProviderUsage,
    listModels,
    testConnection,
    type FetchFn,
    type ModelList,
    type ProviderUsage,
    type TestResult,
} from '../llm-stream.js';
import { limitMessage, limitState, usageAsOf, usageLine, type UsageRecord } from '../llm-usage.js';
import { useLatest } from '../hooks/useLatest.js';
import { OptionToggle } from './PanelChrome.js';
import { AiHelpSheet, NoAiNote } from './AiHelp.js';

export interface AiSectionProps {
    llmSettings: LlmSettings;
    onChangeLlmSettings: (next: LlmSettings) => void;
    chatOptions: ChatOptions;
    onChangeChatOptions: (next: ChatOptions) => void;
    aiUsage: UsageRecord;
    /** the provider calls go through this (a test's fake); the browser's fetch otherwise */
    fetchFn?: FetchFn;
    /** the PC's host name, which a self-hosted server's address starts from */
    pageHost?: string;
}

const isKind = (v: string): v is AiKind => AI_KINDS.some(k => k === v);
/* the address and key must sit unchanged this long before anything is asked of the provider */
const SETTLE_MS = 600;

/** An address a request may go to: a whole http(s) URL with a host. */
export function isCompleteAddress(raw: string): boolean {
    try {
        const url = new URL(raw.trim());
        return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
    } catch {
        /* not a URL (yet): nothing is asked */
        return false;
    }
}

/**
 * The endpoint the model list and usage figures may ask, once the address is complete, the key
 * there when the type needs one, and both unchanged for SETTLE_MS; null until then. The address
 * field hands its value on only when it loses focus (AddressField), so a half-typed address,
 * with the key, never reaches whatever host its prefix names.
 */
function useSettledEndpoint(s: LlmSettings): AiEndpoint | null {
    const [settled, setSettled] = useState<AiEndpoint | null>(null);
    const ready = isCompleteAddress(s.baseUrl) && hasNeededKey(s);
    const id = endpointId(s);
    /* the settings as they are when the timer fires; `id` says when they changed */
    const latest = useLatest(s);
    useEffect(() => {
        setSettled(null);
        if (!ready) return undefined;
        const timer = setTimeout(() => setSettled(latest.current), SETTLE_MS);
        return () => clearTimeout(timer);
    }, [id, ready, latest]);
    return settled;
}

/** SETTINGS-15: the provider's models for the settled key and address. */
function useModelList(endpoint: AiEndpoint | null, fetchFn: FetchFn): ModelList | null {
    const [list, setList] = useState<ModelList | null>(null);
    useEffect(() => {
        setList(null);
        if (!endpoint) return undefined;
        let live = true;
        void listModels(endpoint, fetchFn).then(l => {
            if (live) setList(l);
        });
        return () => {
            live = false;
        };
    }, [endpoint, fetchFn]);
    return list;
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

/** An address typed but not yet handed on, with the saved address it was typed over. */
type PendingAddress = { over: string; text: string } | null;

/** The address as typed, handed to the settings when the field loses focus or Enter is pressed;
 * what's typed meanwhile is reported, so Test can hand it on first (iOS Safari doesn't always
 * blur a field when a button is tapped). */
function AddressField(props: {
    value: string;
    onCommit: (next: string) => void;
    onDraft: (pending: PendingAddress) => void;
}) {
    const [draft, setDraft] = useState(props.value);
    const { value, onDraft } = props;
    useEffect(() => {
        setDraft(value);
        onDraft(null);
    }, [value, onDraft]);
    const commit = () => {
        if (draft !== props.value) props.onCommit(draft);
    };
    return (
        <label className="ai-field">
            <span>Address</span>
            <input
                className="fm-input"
                type="url"
                inputMode="url"
                autoCapitalize="off"
                spellCheck={false}
                value={draft}
                placeholder="http://server:port/v1"
                onChange={e => {
                    setDraft(e.currentTarget.value);
                    props.onDraft({ over: props.value, text: e.currentTarget.value });
                }}
                onBlur={commit}
                onKeyDown={e => {
                    if (e.key === 'Enter') commit();
                }}
            />
        </label>
    );
}

function KindPicker(props: AiSectionProps) {
    const { llmSettings: s } = props;
    return (
        <label className="ai-field">
            <span>Type of AI key</span>
            <select
                className="fm-input"
                value={s.kind}
                onChange={e => {
                    const kind = e.currentTarget.value;
                    if (!isKind(kind) || kind === s.kind) return;
                    props.onChangeLlmSettings(
                        switchKind(s, kind, props.pageHost ?? window.location.hostname),
                    );
                }}
            >
                {AI_KINDS.map(k => (
                    <option key={k} value={k}>
                        {AI_KIND_INFO[k].label}
                    </option>
                ))}
            </select>
        </label>
    );
}

/** SETTINGS-13: the fields this type needs, and no others. */
function ConnectionFields(
    props: AiSectionProps & {
        models: ModelList | null;
        onAddressDraft: (pending: PendingAddress) => void;
    },
) {
    const { llmSettings: s, onChangeLlmSettings: set, models } = props;
    const info = AI_KIND_INFO[s.kind];
    return (
        <>
            {info.editableAddress && (
                <AddressField
                    value={s.baseUrl}
                    onCommit={baseUrl => set({ ...s, baseUrl })}
                    onDraft={props.onAddressDraft}
                />
            )}
            {info.key !== 'none' && (
                <label className="ai-field">
                    <span>{info.keyLabel}</span>
                    <input
                        className="fm-input"
                        type="password"
                        autoComplete="off"
                        value={keyFieldValue(s)}
                        onChange={e => set(withApiKey(s, e.currentTarget.value))}
                    />
                </label>
            )}
            <label className="ai-field">
                <span>Model</span>
                <input
                    className="fm-input"
                    type="text"
                    list="ai-model-list"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={s.model}
                    placeholder={
                        models?.kind === 'listed' ? 'Pick or type a model' : 'Type a model name'
                    }
                    onChange={e => set({ ...s, model: e.currentTarget.value })}
                />
                <datalist id="ai-model-list">
                    {models?.kind === 'listed' &&
                        models.ids.map(id => <option key={id} value={id} />)}
                </datalist>
                {models?.kind === 'unlisted' && (
                    <span className="ai-field-note">No model list: {models.reason}</span>
                )}
            </label>
        </>
    );
}

/** SETTINGS-16: one short request, then "Connected" or the provider's own words. `commit`
 * hands on anything still being typed and gives the settings to test. A result is shown only
 * while the settings are still the ones it tested: it would answer for the wrong key. */
function TestRow(props: { settings: LlmSettings; fetchFn: FetchFn; commit: () => LlmSettings }) {
    const [run, setRun] = useState<{ of: string; result: 'testing' | TestResult } | null>(null);
    const shown = run && run.of === JSON.stringify(props.settings) ? run.result : 'idle';
    return (
        <div className="ai-test-row">
            <button
                type="button"
                className="tool-btn"
                disabled={shown === 'testing'}
                onClick={() => {
                    const tested = props.commit();
                    const of = JSON.stringify(tested);
                    setRun({ of, result: 'testing' });
                    void testConnection(tested, props.fetchFn).then(result => {
                        setRun(prev => (prev?.of === of ? { of, result } : prev));
                    });
                }}
            >
                {shown === 'testing' ? 'Testing…' : 'Test'}
            </button>
            {typeof shown === 'object' && (
                <span className={`ai-test-result ${shown.ok ? 'is-ok' : 'is-error'}`} role="status">
                    {shown.ok ? 'Connected' : shown.message}
                </span>
            )}
        </div>
    );
}

const parseLimit = (raw: string): number | undefined => {
    const n = Number(raw.replace(/[\s,]/g, ''));
    return raw.trim() && Number.isInteger(n) && n > 0 ? n : undefined;
};

/** SETTINGS-11: the provider's figures where it reports them, the device's count, and the limits. */
function UsageBlock(props: AiSectionProps & { fetchFn: FetchFn; endpoint: AiEndpoint | null }) {
    const { llmSettings: s, onChangeLlmSettings: set, aiUsage } = props;
    const provider = useProviderUsage(props.endpoint, props.fetchFn);
    const now = new Date();
    const uncounted = usageAsOf(aiUsage, now).uncountedReplies;
    const hasLimit = s.tokensPerDay !== undefined || s.tokensPerMonth !== undefined;
    const state = limitState(aiUsage, s, now);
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
            {provider?.kind === 'reported' && <p className="ai-usage-line">{provider.text}</p>}
            {provider?.kind === 'unavailable' && (
                <p className="ai-usage-line">Usage from the AI unavailable: {provider.reason}</p>
            )}
            <p className="ai-usage-line">{usageLine(aiUsage, now)}</p>
            {state.status !== 'ok' && (
                <p
                    className={`ai-usage-line ${state.status === 'reached' ? 'is-limited' : 'is-warn'}`}
                >
                    {limitMessage(state)}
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

export function AiSection(props: AiSectionProps) {
    const { llmSettings: s, chatOptions } = props;
    const fetchFn = props.fetchFn ?? fetch;
    const endpoint = useSettledEndpoint(s);
    const models = useModelList(endpoint, fetchFn);
    const info = AI_KIND_INFO[s.kind];
    const [helpOpen, setHelpOpen] = useState(false);
    const pendingAddress = useRef<PendingAddress>(null);
    const onAddressDraft = useCallback((p: PendingAddress) => {
        pendingAddress.current = p;
    }, []);
    /* the address as typed, saved before anything is sent with it */
    const commitTyped = (): LlmSettings => {
        const p = pendingAddress.current;
        pendingAddress.current = null;
        if (!p || p.over !== s.baseUrl || p.text === s.baseUrl) return s;
        const next = { ...s, baseUrl: p.text };
        props.onChangeLlmSettings(next);
        return next;
    };
    return (
        <div className="settings-section ai-section">
            {settingsProblem(s) !== null && (
                <div className="settings-plate">
                    <NoAiNote />
                </div>
            )}
            <div className="settings-plate ai-fields">
                <KindPicker {...props} />
                {s.keyNotCarried === 'moved' && (
                    <p className="ai-note" role="status">
                        Your AI key doesn&apos;t move with your settings to a new address: type it
                        again here.
                    </p>
                )}
                {s.keyNotCarried === 'subscription' && (
                    <p className="ai-note" role="status">
                        The Claude subscription key saved here before can&apos;t be used: Anthropic
                        doesn&apos;t allow subscriptions in other apps. Add an Anthropic API key.
                    </p>
                )}
                <ConnectionFields {...props} models={models} onAddressDraft={onAddressDraft} />
                <TestRow settings={s} fetchFn={fetchFn} commit={commitTyped} />
                {/* SETTINGS-19: a pop-up over the page, not a sub-page of Settings (SETTINGS-02) */}
                <button
                    type="button"
                    className="text-link-btn ai-help-link"
                    onClick={() => setHelpOpen(true)}
                >
                    How to set this up
                </button>
                {helpOpen && <AiHelpSheet topic={s.kind} onClose={() => setHelpOpen(false)} />}
            </div>
            {info.fastModel && (
                <OptionToggle
                    label="Fast AI responses (Haiku 4.5)"
                    checked={Boolean(chatOptions.fastMode)}
                    onToggle={() =>
                        props.onChangeChatOptions({
                            ...chatOptions,
                            fastMode: !chatOptions.fastMode,
                        })
                    }
                />
            )}
            <UsageBlock {...props} fetchFn={fetchFn} endpoint={endpoint} />
        </div>
    );
}
