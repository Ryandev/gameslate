/* Settings → Chat AI: which AI this device's chat talks to, straight from the browser. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatOptions } from '../settings/appConfig.js';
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
} from '../ai/ai-settings.js';
import { insecureServerProblem } from '../connection/secure-page.js';
import {
    listModels,
    testConnection,
    type FetchFn,
    type ModelList,
    type TestResult,
} from '../ai/llm-stream.js';
import type { UsageRecord } from '../ai/llm-usage.js';
import { useLatest } from '../hooks/useLatest.js';
import { OptionToggle } from './PanelChrome.js';
import { AiHelpSheet, NoAiNote } from './AiHelp.js';
import { ChoiceRows, type ChoiceOption } from './ChoiceRows.js';
import { useChatOff } from '../chat/chatOff.js';
import { UsageBlock } from './AiUsage.js';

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

/* the address and key must sit unchanged this long before anything is asked of the provider */
const SETTLE_MS = 600;

/** An address a request may go to: a whole http(s) URL with a host. */
export function isCompleteAddress(raw: string): boolean {
    try {
        const url = new URL(raw.trim());
        return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
    } catch {
        /* Recovered: not a URL (yet): nothing is asked */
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

/** A model list, with the endpoint (`endpointId`) it was fetched for. */
export interface EndpointModels {
    endpoint: string;
    list: ModelList;
}

/** SETTINGS-15: the provider's models for the settled key and address. */
function useModelList(endpoint: AiEndpoint | null, fetchFn: FetchFn): EndpointModels | null {
    const [list, setList] = useState<EndpointModels | null>(null);
    useEffect(() => {
        setList(null);
        if (!endpoint) return undefined;
        let live = true;
        const id = endpointId(endpoint);
        void listModels(endpoint, fetchFn).then(l => {
            if (live) setList({ endpoint: id, list: l });
        });
        return () => {
            live = false;
        };
    }, [endpoint, fetchFn]);
    return list;
}

/** The list, only while it is for the settings as they are now: the render after a switch of
 * type would otherwise show the old provider's list and prices (SETTINGS-37). */
export const currentModels = (models: EndpointModels | null, s: AiEndpoint): ModelList | null =>
    models !== null && models.endpoint === endpointId(s) ? models.list : null;

/* the model list's prices: none yet while it loads, none at all when there's no list */
const listPricesOf = (models: ModelList | null) =>
    models === null ? undefined : models.kind === 'listed' ? (models.prices ?? {}) : {};

/** An address typed but not yet handed on, with the saved address it was typed over. */
type PendingAddress = { over: string; text: string } | null;

/** The address as typed, handed to the settings when the field loses focus or Enter is pressed;
 * what's typed meanwhile is reported, so Test can hand it on first (iOS Safari doesn't always
 * blur a field when a button is tapped). */
function AddressField(props: {
    value: string;
    onCommit: (next: string) => void;
    onDraft: (pending: PendingAddress) => void;
    /** PAIRING-38: why this page can't reach the saved address, said under it */
    unreachable: string | null;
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
                aria-describedby={props.unreachable === null ? undefined : 'ai-address-note'}
            />
            {props.unreachable !== null && (
                <span id="ai-address-note" className="ai-field-note ai-insecure-note" role="status">
                    {props.unreachable}
                </span>
            )}
        </label>
    );
}

const KIND_OPTIONS: readonly ChoiceOption<AiKind>[] = AI_KINDS.map(k => ({
    value: k,
    label: AI_KIND_INFO[k].label,
}));

/** SETTINGS-12, SETTINGS-354: a row per type. An arrow key picks every row it passes, so the
 * settings left behind (a typed key included) are kept here, in memory only, and come back when
 * their row is picked again (SETTINGS-357); the device's limits are always the current ones. */
function KindPicker(props: AiSectionProps) {
    const { llmSettings: s } = props;
    const left = useRef<Partial<Record<AiKind, LlmSettings>>>({});
    return (
        <ChoiceRows
            legend="Type of AI key"
            look="settings"
            options={KIND_OPTIONS}
            value={s.kind}
            onChange={kind => {
                if (kind === s.kind) return;
                left.current[s.kind] = s;
                const back = left.current[kind];
                const fresh = switchKind(s, kind, props.pageHost ?? window.location.hostname);
                props.onChangeLlmSettings(
                    back === undefined
                        ? fresh
                        : {
                              ...back,
                              tokensPerDay: s.tokensPerDay,
                              tokensPerMonth: s.tokensPerMonth,
                          },
                );
            }}
        />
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
    /* PAIRING-38: said once, under the address; the model list's failure would repeat it */
    const unreachable = insecureServerProblem(s);
    return (
        <>
            {info.editableAddress && (
                <AddressField
                    value={s.baseUrl}
                    onCommit={baseUrl => set({ ...s, baseUrl })}
                    onDraft={props.onAddressDraft}
                    unreachable={unreachable}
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
                {models?.kind === 'unlisted' && unreachable === null && (
                    <span className="ai-field-note">No model list: {models.reason}</span>
                )}
            </label>
        </>
    );
}

/* PAIRING-38: Test's answer when the note under the address already says why */
const NOT_SENT = 'Not sent: see the note under Address.';

/** What Test's answer says: the note's words aren't said twice. */
const testResultText = (result: TestResult, settings: LlmSettings): string =>
    result.ok
        ? 'Connected'
        : result.message === insecureServerProblem(settings)
          ? NOT_SENT
          : result.message;

/** SETTINGS-16: one short request, then "Connected" or the provider's own words. `commit`
 * hands on anything still being typed and gives the settings to test. A result is shown only
 * while the settings are still the ones it tested: it would answer for the wrong key. */
function TestRow(props: {
    settings: LlmSettings;
    usage: UsageRecord;
    fetchFn: FetchFn;
    commit: () => LlmSettings;
}) {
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
                    const spend = { usage: props.usage, now: new Date() };
                    void testConnection(tested, spend, props.fetchFn).then(result => {
                        setRun(prev => (prev?.of === of ? { of, result } : prev));
                    });
                }}
            >
                {shown === 'testing' ? 'Testing…' : 'Test'}
            </button>
            {typeof shown === 'object' && (
                <span className={`ai-test-result ${shown.ok ? 'is-ok' : 'is-error'}`} role="status">
                    {testResultText(shown, props.settings)}
                </span>
            )}
        </div>
    );
}

function AiSectionBody(props: AiSectionProps) {
    const { llmSettings: s, chatOptions } = props;
    const fetchFn = props.fetchFn ?? fetch;
    const endpoint = useSettledEndpoint(s);
    const models = currentModels(useModelList(endpoint, fetchFn), s);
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
                <TestRow
                    settings={s}
                    usage={props.aiUsage}
                    fetchFn={fetchFn}
                    commit={commitTyped}
                />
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
            <UsageBlock
                {...props}
                fetchFn={fetchFn}
                endpoint={endpoint}
                listPrices={listPricesOf(models)}
            />
        </div>
    );
}

/** Settings → Chat AI; in the demo page (DEMO-06) a note in place of the key and the model. */
export function AiSection(props: AiSectionProps) {
    const chatOff = useChatOff();
    if (chatOff === null) return <AiSectionBody {...props} />;
    return (
        <div className="settings-section ai-section" data-testid="chat-off">
            <p>{chatOff}</p>
        </div>
    );
}
