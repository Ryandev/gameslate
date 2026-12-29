/* Settings → Chat AI, steps 1 and 2: which AI, and its key and address (SETTINGS-12, 13, 834). */
import { useEffect, useId, useRef, useState } from 'react';
import {
    AI_KIND_INFO,
    keyFieldValue,
    switchKind,
    withApiKey,
    type AiKind,
    type LlmSettings,
} from '../ai/ai-settings.js';
import { KEY_PAGE, KIND_LINE } from '../ai/ai-help.js';
import { providerName } from '../ai/ai-busy.js';
import type { ModelList } from '../ai/llm-stream.js';
import { insecureServerProblem } from '../connection/secure-page.js';
import { AiHelpSheet } from './AiHelp.js';
import { ChoiceRows, type ChoiceMade, type ChoiceOption } from './ChoiceRows.js';

/* the order of the picture the maintainer approved (2026-12-29); the names are SETTINGS-12's */
const KIND_ORDER: readonly AiKind[] = [
    'gemini',
    'anthropic',
    'openai',
    'openrouter',
    'litellm',
    'local',
    'openai-compatible',
];

const KIND_OPTIONS: readonly ChoiceOption<AiKind>[] = KIND_ORDER.map(k => {
    const help = KIND_LINE[k];
    return { value: k, label: AI_KIND_INFO[k].label, ...(help === undefined ? {} : { help }) };
});

interface SettingsEdit {
    settings: LlmSettings;
    onSet: (next: LlmSettings) => void;
}

/** SETTINGS-357: an arrow key picks every row it passes, so the settings left behind (a typed key
 * included) are kept here, in memory only, and come back when their row is picked again; the
 * device's limits are always the current ones. */
export function useKindSwitch({ settings: s, onSet }: SettingsEdit, pageHost: string) {
    const left = useRef<Partial<Record<AiKind, LlmSettings>>>({});
    return (kind: AiKind) => {
        if (kind === s.kind) return;
        left.current[s.kind] = s;
        const back = left.current[kind];
        const limits = { tokensPerDay: s.tokensPerDay, tokensPerMonth: s.tokensPerMonth };
        onSet(back === undefined ? switchKind(s, kind, pageHost) : { ...back, ...limits });
    };
}

/** SETTINGS-12, SETTINGS-354: a row per type. */
export function KindRows(props: {
    kind: AiKind;
    labelledBy: string;
    onChange: (kind: AiKind, how: ChoiceMade) => void;
    onKeep: () => void;
}) {
    const [choosing, setChoosing] = useState(false);
    return (
        <>
            <ChoiceRows
                labelledBy={props.labelledBy}
                look="settings"
                options={KIND_OPTIONS}
                value={props.kind}
                onChange={props.onChange}
                onKeep={props.onKeep}
            />
            {/* CHAT-05: a short way to the free ones, and that nobody pays for the links */}
            <div className="ai-links">
                <button type="button" className="text-link-btn" onClick={() => setChoosing(true)}>
                    How to choose
                </button>
                <span className="ai-small">
                    Not sponsored: GameSlate gets nothing from these links.
                </span>
            </div>
            {choosing && <AiHelpSheet topic="choose" onClose={() => setChoosing(false)} />}
        </>
    );
}

/** An address typed but not yet handed on, with the saved address it was typed over. */
export type PendingAddress = { over: string; text: string } | null;

/** The address as typed, handed to the settings when the field loses focus or Enter is pressed;
 * what's typed meanwhile is reported, so a button can hand it on first (iOS Safari doesn't always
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

/** SETTINGS-834: the check while it runs, or the provider's words for a key it doesn't take. */
function CheckLine(props: { checking: boolean; models: ModelList | null }) {
    const refused = props.models?.kind === 'unlisted' && props.models.refused === true;
    if (!props.checking && !refused) return null;
    const words = props.models?.kind === 'unlisted' ? props.models.reason : 'Checking…';
    return (
        <p className={`ai-check${refused ? ' is-error' : ''}`} role="status">
            {words}
        </p>
    );
}

/** Why a key typed on this device before has to be typed again (SETTINGS-18, 27). */
function KeyNotCarried(props: { why: LlmSettings['keyNotCarried'] }) {
    if (props.why === undefined) return null;
    return (
        <p className="ai-note" role="status">
            {props.why === 'moved'
                ? "Your AI key doesn't move with your settings to a new address: type it again here."
                : "The Claude subscription key saved here before can't be used: Anthropic doesn't allow subscriptions in other apps. Add an Anthropic API key."}
        </p>
    );
}

export function keyStepTitle(kind: AiKind): string {
    const { editableAddress, key } = AI_KIND_INFO[kind];
    if (!editableAddress) return 'Paste your key';
    return key === 'none' ? 'Its address' : 'Its address and key';
}

function KeyField({ settings: s, onSet }: SettingsEdit) {
    const info = AI_KIND_INFO[s.kind];
    const staysId = useId();
    return (
        <>
            <label className="ai-field">
                {/* where there is only a key, the step's own title shows what goes here */}
                <span className={info.editableAddress ? undefined : 'visually-hidden'}>
                    {info.keyLabel}
                </span>
                <input
                    className="fm-input"
                    type="password"
                    autoComplete="off"
                    placeholder="Paste it here"
                    value={keyFieldValue(s)}
                    aria-describedby={staysId}
                    onChange={e => onSet(withApiKey(s, e.currentTarget.value))}
                />
            </label>
            <p id={staysId} className="ai-small">
                It stays on this device.
            </p>
        </>
    );
}

/** SETTINGS-13: the fields this type needs, and no others. */
export function KeyFields(
    props: SettingsEdit & {
        models: ModelList | null;
        checking: boolean;
        onAddressDraft: (pending: PendingAddress) => void;
    },
) {
    const { settings: s, onSet } = props;
    const info = AI_KIND_INFO[s.kind];
    const keyPage = KEY_PAGE[s.kind];
    const [helpOpen, setHelpOpen] = useState(false);
    /* PAIRING-38: said once, under the address; the check's failure would repeat it */
    const unreachable = insecureServerProblem(s);
    return (
        <div className="ai-fields">
            <KeyNotCarried why={s.keyNotCarried} />
            {info.editableAddress && (
                <AddressField
                    value={s.baseUrl}
                    onCommit={baseUrl => onSet({ ...s, baseUrl })}
                    onDraft={props.onAddressDraft}
                    unreachable={unreachable}
                />
            )}
            {info.key !== 'none' && <KeyField settings={s} onSet={onSet} />}
            {unreachable === null && <CheckLine checking={props.checking} models={props.models} />}
            <div className="ai-links">
                {keyPage !== undefined && (
                    <a className="ai-link" href={keyPage} target="_blank" rel="noreferrer">
                        Get a key from {providerName(s.kind)}
                    </a>
                )}
                {/* SETTINGS-19: a pop-up over the page, not a sub-page of Settings (SETTINGS-02) */}
                <button type="button" className="text-link-btn" onClick={() => setHelpOpen(true)}>
                    How to set this up
                </button>
            </div>
            {helpOpen && <AiHelpSheet topic={s.kind} onClose={() => setHelpOpen(false)} />}
        </div>
    );
}
