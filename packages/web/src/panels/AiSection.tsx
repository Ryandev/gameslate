/* Settings → Chat AI: which AI this device's chat talks to, straight from the browser, set up in
 * four steps (SETTINGS-834 to 841). */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ChatOptions } from '../settings/appConfig.js';
import {
    AI_KIND_INFO,
    endpointId,
    hasNeededKey,
    hasNeededLimit,
    type LlmSettings,
} from '../ai/ai-settings.js';
import { modelName, suggestedIn } from '../ai/ai-models.js';
import { lookUpPrice } from '../ai/llm-estimate.js';
import type { FetchFn, ModelList } from '../ai/llm-stream.js';
import type { UsageRecord } from '../ai/llm-usage.js';
import { insecureServerProblem } from '../connection/secure-page.js';
import { useChatOff } from '../chat/chatOff.js';
import { isCompleteAddress, useKeyCheck } from '../hooks/useKeyCheck.js';
import { OptionToggle } from './PanelChrome.js';
import {
    KeyFields,
    keyStepTitle,
    KindRows,
    useKindSwitch,
    type PendingAddress,
} from './AiConnection.js';
import { LimitFields, limitSummary } from './AiLimitStep.js';
import { ModelFields } from './AiModelStep.js';
import { AiStart } from './AiStart.js';
import { AiStep, useFocusKept, type StepState } from './AiStep.js';
import { UsageBlock } from './AiUsage.js';
import type { ChoiceMade } from './ChoiceRows.js';

export interface AiSectionProps {
    llmSettings: LlmSettings;
    onChangeLlmSettings: (next: LlmSettings) => void;
    chatOptions: ChatOptions;
    onChangeChatOptions: (next: ChatOptions) => void;
    aiUsage: UsageRecord;
    isGameRunning: boolean;
    /** opens Chat (SETTINGS-841) */
    onStartChat: () => void;
    /** the provider calls go through this (a test's fake); the browser's fetch otherwise */
    fetchFn?: FetchFn;
    /** the PC's host name, which a self-hosted server's address starts from */
    pageHost?: string;
}

/* the model list's prices: none yet while it loads, none at all when there's no list */
const listPricesOf = (models: ModelList | null) =>
    models === null ? undefined : models.kind === 'listed' ? (models.prices ?? {}) : {};

type StepId = 'kind' | 'key' | 'model' | 'limit';

/**
 * Which steps are open (SETTINGS-837): one that still needs an answer, its partner until both have
 * one, and one the player holds open. A row an arrow key passes, or a letter typed, holds its step
 * (there may be more to come); a tap, Enter, or Done lets it close.
 */
function useSteps(done: { connected: boolean; chosen: boolean }) {
    const [held, setHeld] = useState<ReadonlySet<StepId>>(new Set());
    const hold = (id: StepId) => setHeld(prev => new Set(prev).add(id));
    const release = (id: StepId) => setHeld(prev => new Set([...prev].filter(h => h !== id)));
    const settle = (id: StepId, how: ChoiceMade) => (how === 'picked' ? release(id) : hold(id));
    const stateOf = (id: StepId, onDone?: () => void): StepState => {
        const finished = id === 'kind' || id === 'key' ? done.connected : done.chosen;
        const close = () => {
            onDone?.();
            release(id);
        };
        return {
            open: !finished || held.has(id),
            onChange: () => hold(id),
            onDone: finished ? close : undefined,
        };
    };
    return { hold, release, settle, stateOf };
}

/**
 * Whether the provider took the key (SETTINGS-834). One this device already held when the page
 * opened counts while it is checked, so a finished setup opens finished; so does one that couldn't
 * be checked at all (no list, no answer), since only the provider's refusal says it is wrong.
 */
function useConnected(s: LlmSettings, models: ModelList | null): boolean {
    const ready =
        isCompleteAddress(s.baseUrl) && hasNeededKey(s) && insecureServerProblem(s) === null;
    const id = endpointId(s);
    const accepted = useRef(ready ? id : null);
    const taken = models !== null && (models.kind === 'listed' || !models.refused);
    useEffect(() => {
        if (taken) accepted.current = id;
    }, [taken, id]);
    return ready && (models === null ? accepted.current === id : taken);
}

/** The finished key step's line. Only a type whose list or usage needs the key is told it works. */
function keyLine(s: LlmSettings, models: ModelList | null): { label: string; value: string } {
    const keyed = AI_KIND_INFO[s.kind].key === 'required';
    const label = keyed ? 'Key' : 'Server';
    if (models === null) return { label, value: 'Checking…' };
    if (models.kind === 'unlisted') return { label, value: 'Saved, not checked' };
    return { label, value: keyed ? 'Key works' : 'Connected' };
}

function UncheckedNote(props: { models: ModelList | null; onAgain: () => void }) {
    if (props.models?.kind !== 'unlisted') return null;
    return (
        <div className="ai-links ai-step-note">
            <span className="ai-small">{props.models.reason}</span>
            <button type="button" className="text-link-btn" onClick={props.onAgain}>
                Check again
            </button>
        </div>
    );
}

/** The address as typed, saved before anything is done with it. */
function useTypedAddress(s: LlmSettings, onSet: (next: LlmSettings) => void) {
    const pending = useRef<PendingAddress>(null);
    const onAddressDraft = useCallback((p: PendingAddress) => {
        pending.current = p;
    }, []);
    const commit = (): LlmSettings => {
        const p = pending.current;
        pending.current = null;
        if (!p || p.over !== s.baseUrl || p.text === s.baseUrl) return s;
        const next = { ...s, baseUrl: p.text };
        onSet(next);
        return next;
    };
    return { onAddressDraft, commit };
}

/** SETTINGS-835: a device with no model yet starts on the second suggestion the list has. The
 * settings come back with it, so the first render with the list already marks its row. */
function useFirstModel(
    s: LlmSettings,
    models: ModelList | null,
    onSet: (s: LlmSettings) => void,
): LlmSettings {
    const pick =
        models?.kind === 'listed' && s.model.trim() === ''
            ? suggestedIn(s.kind, models.ids).at(-1)?.id
            : undefined;
    useEffect(() => {
        if (pick !== undefined) onSet({ ...s, model: pick });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per pick: `s` is this render's, the one the pick was made for
    }, [pick]);
    return pick === undefined ? s : { ...s, model: pick };
}

interface StepsProps extends AiSectionProps {
    fetchFn: FetchFn;
    models: ModelList | null;
    checkAgain: () => void;
    checking: boolean;
}

function ConnectionSteps(
    props: StepsProps & {
        steps: ReturnType<typeof useSteps>;
        typed: ReturnType<typeof useTypedAddress>;
    },
) {
    const { llmSettings: s, onChangeLlmSettings: onSet, models, steps, typed } = props;
    const info = AI_KIND_INFO[s.kind];
    const switchTo = useKindSwitch(
        { settings: s, onSet },
        props.pageHost ?? window.location.hostname,
    );
    return (
        <>
            <AiStep
                n={1}
                title="Which AI do you use?"
                label="AI"
                value={info.label}
                state={steps.stateOf('kind')}
            >
                {titleId => (
                    <KindRows
                        kind={s.kind}
                        labelledBy={titleId}
                        onChange={(kind, how) => {
                            switchTo(kind);
                            steps.settle('kind', how);
                        }}
                        onKeep={() => steps.release('kind')}
                    />
                )}
            </AiStep>
            <AiStep
                n={2}
                title={keyStepTitle(s.kind)}
                {...keyLine(s, models)}
                note={<UncheckedNote models={models} onAgain={props.checkAgain} />}
                state={steps.stateOf('key', typed.commit)}
            >
                {() => (
                    /* a server that may take a key but answers without one would close the step
                     * under a player still typing: it waits for Done */
                    <div onFocus={info.key === 'required' ? undefined : () => steps.hold('key')}>
                        <KeyFields
                            key={s.kind}
                            settings={s}
                            onSet={next => {
                                onSet(next);
                                /* a new key closes its step by itself once it works */
                                if (info.key === 'required') steps.release('key');
                            }}
                            models={models}
                            checking={props.checking}
                            onAddressDraft={typed.onAddressDraft}
                        />
                    </div>
                )}
            </AiStep>
        </>
    );
}

function ChoiceSteps(props: StepsProps & { steps: ReturnType<typeof useSteps> }) {
    const { llmSettings: s, onChangeLlmSettings: onSet, models, steps, pageHost } = props;
    const now = new Date();
    const lookup = (model: string) =>
        lookUpPrice({ ...s, model }, listPricesOf(models), now, pageHost);
    const fastModel = props.chatOptions.fastMode ? AI_KIND_INFO[s.kind].fastModel : undefined;
    return (
        <>
            <AiStep
                n={3}
                title="Model"
                label="Model"
                value={modelName(s.kind, s.model)}
                state={steps.stateOf('model')}
            >
                {titleId => (
                    <ModelFields
                        settings={s}
                        models={models}
                        labelledBy={titleId}
                        priceOf={model => {
                            const found = lookup(model);
                            return found.kind === 'price' ? found.price : null;
                        }}
                        onModel={(model, how) => {
                            onSet({ ...s, model });
                            steps.settle('model', how);
                        }}
                        onKeep={() => steps.release('model')}
                    />
                )}
            </AiStep>
            <AiStep
                n={4}
                title="Most it may use in a day"
                {...limitSummary(s)}
                state={steps.stateOf('limit')}
            >
                {titleId => (
                    <LimitFields
                        settings={s}
                        usage={props.aiUsage}
                        lookup={lookup(s.model)}
                        fastModel={fastModel}
                        required={!hasNeededLimit(s, pageHost)}
                        pageHost={pageHost}
                        labelledBy={titleId}
                        onLimits={(limits, how) => {
                            onSet({ ...s, ...limits });
                            steps.settle('limit', how);
                        }}
                        onKeep={() => steps.release('limit')}
                    />
                )}
            </AiStep>
        </>
    );
}

function FastToggle(props: Pick<AiSectionProps, 'chatOptions' | 'onChangeChatOptions'>) {
    const { chatOptions } = props;
    return (
        <OptionToggle
            label="Fast AI responses (Haiku 4.5)"
            checked={Boolean(chatOptions.fastMode)}
            onToggle={() =>
                props.onChangeChatOptions({ ...chatOptions, fastMode: !chatOptions.fastMode })
            }
        />
    );
}

function AiSectionBody(props: AiSectionProps) {
    const { llmSettings: saved, onChangeLlmSettings: onSet, aiUsage } = props;
    const fetchFn = props.fetchFn ?? fetch;
    const { endpoint, models, checkAgain } = useKeyCheck(saved, fetchFn);
    const s = useFirstModel(saved, models, onSet);
    const connected = useConnected(s, models);
    const chosen = s.model.trim() !== '' && hasNeededLimit(s, props.pageHost);
    const steps = useSteps({ connected, chosen });
    const typed = useTypedAddress(s, onSet);
    const root = useRef<HTMLDivElement>(null);
    useFocusKept(root);
    const stepsProps = {
        ...props,
        llmSettings: s,
        fetchFn,
        models,
        checkAgain,
        checking: endpoint !== null && models === null,
    };
    const used = aiUsage.monthTokens > 0 || aiUsage.uncountedReplies > 0;
    let later: ReactNode = null;
    if (connected) {
        later = (
            <>
                <ChoiceSteps {...stepsProps} steps={steps} />
                <AiStart
                    settings={s}
                    usage={aiUsage}
                    models={models}
                    fetchFn={fetchFn}
                    done={chosen}
                    gameRunning={props.isGameRunning}
                    commit={typed.commit}
                    onChangeSettings={onSet}
                    onStartChat={props.onStartChat}
                />
            </>
        );
    }
    return (
        <div className="settings-section ai-section" ref={root}>
            <div className="settings-plate ai-steps">
                <ConnectionSteps {...stepsProps} steps={steps} typed={typed} />
                {later}
            </div>
            {connected && AI_KIND_INFO[s.kind].fastModel && <FastToggle {...props} />}
            {(connected || used) && (
                <UsageBlock
                    llmSettings={s}
                    aiUsage={aiUsage}
                    fetchFn={fetchFn}
                    endpoint={endpoint}
                />
            )}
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
