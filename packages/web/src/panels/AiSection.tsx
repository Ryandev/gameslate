/* Settings → Chat AI: which AI this device's chat talks to, straight from the browser, set up in
 * four steps (SETTINGS-835 to 842). */
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import type { ChatOptions } from '../settings/appConfig.js';
import { AI_KIND_INFO, hasNeededLimit, type LlmSettings } from '../ai/ai-settings.js';
import { modelName, suggestedIn } from '../ai/ai-models.js';
import { lookUpPrice } from '../ai/llm-estimate.js';
import { uncheckedReason, type FetchFn, type ModelList } from '../ai/llm-stream.js';
import type { OnReplyUsage } from '../ai/reply-count.js';
import type { UsageRecord } from '../ai/llm-usage.js';
import { useChatOff } from '../chat/chatOff.js';
import { useKeyCheck } from '../hooks/useKeyCheck.js';
import { OptionToggle } from './PanelChrome.js';
import {
    KeyFields,
    keyStepTitle,
    KindRows,
    refusalOf,
    UncheckedNote,
    useKindSwitch,
    type KeyCheck,
    type PendingAddress,
} from './AiConnection.js';
import { LimitFields, limitSummary } from './AiLimitStep.js';
import { ModelFields } from './AiModelStep.js';
import { AiStart } from './AiStart.js';
import { AiStep, useFocusKept } from './AiStep.js';
import { useConnected, useKeyStep, useSteps, type Steps } from './useAiSteps.js';
import { UsageBlock } from './AiUsage.js';

export interface AiSectionProps {
    llmSettings: LlmSettings;
    onChangeLlmSettings: (next: LlmSettings) => void;
    chatOptions: ChatOptions;
    onChangeChatOptions: (next: ChatOptions) => void;
    aiUsage: UsageRecord;
    /** counts the test question like any reply (SETTINGS-11) */
    onReplyUsage: OnReplyUsage;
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

/** The finished key step's line. Only a type whose list or usage needs the key is told it works. */
function keyLine(s: LlmSettings, models: ModelList | null): { label: string; value: string } {
    const keyed = AI_KIND_INFO[s.kind].key === 'required';
    const label = keyed ? 'Key' : 'Server';
    if (models === null) return { label, value: 'Checking…' };
    if (uncheckedReason(models) !== null) return { label, value: 'Saved, not checked' };
    return { label, value: keyed ? 'Key works' : 'Connected' };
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
    check: KeyCheck;
}

function ConnectionSteps(
    props: StepsProps & {
        steps: Steps;
        connection: ReturnType<typeof useConnected>;
        typed: ReturnType<typeof useTypedAddress>;
    },
) {
    const { llmSettings: s, onChangeLlmSettings: onSet, models, steps, typed, check } = props;
    const switchTo = useKindSwitch(
        { settings: s, onSet },
        props.pageHost ?? window.location.hostname,
    );
    const key = useKeyStep({
        settings: s,
        models,
        steps,
        connection: props.connection,
        commit: typed.commit,
    });
    return (
        <>
            <AiStep
                n={1}
                title="Which AI do you use?"
                label="AI"
                value={AI_KIND_INFO[s.kind].label}
                state={steps.stateOf('kind')}
            >
                {titleId => (
                    <KindRows
                        kind={s.kind}
                        labelledBy={titleId}
                        onChange={(kind, how) => {
                            switchTo(kind);
                            key.reset();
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
                note={<UncheckedNote {...check} />}
                state={key.state}
            >
                {() => (
                    <div onFocus={key.onFocus}>
                        <KeyFields
                            key={s.kind}
                            settings={s}
                            onSet={next => {
                                onSet(next);
                                key.onEdit();
                            }}
                            onEnter={key.finish}
                            check={check}
                            refusal={refusalOf(models)}
                            onAddressDraft={typed.onAddressDraft}
                        />
                    </div>
                )}
            </AiStep>
        </>
    );
}

function ChoiceSteps(props: StepsProps & { steps: Steps }) {
    const { llmSettings: s, onChangeLlmSettings: onSet, models, steps, pageHost } = props;
    const now = new Date();
    const lookup = (model: string) =>
        lookUpPrice({ ...s, model }, listPricesOf(models), now, pageHost);
    const fastModel = props.chatOptions.fastMode ? AI_KIND_INFO[s.kind].fastModel : undefined;
    const fast =
        fastModel === undefined ? undefined : { model: fastModel, lookup: lookup(fastModel) };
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
                        fast={fast}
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
            label="Fast AI responses (Haiku 5.5)"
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
    const { endpoint, models, unchecked, checkAgain } = useKeyCheck(saved, fetchFn);
    const s = useFirstModel(saved, models, onSet);
    const connection = useConnected(s, models);
    const { connected } = connection;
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
        check: { reason: unchecked, checking: endpoint !== null && models === null, checkAgain },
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
                    onReplyUsage={props.onReplyUsage}
                    onChangeSettings={onSet}
                    onStartChat={props.onStartChat}
                />
            </>
        );
    }
    return (
        <div className="settings-section ai-section" ref={root}>
            <div className="settings-plate ai-steps">
                <ConnectionSteps
                    {...stepsProps}
                    steps={steps}
                    connection={connection}
                    typed={typed}
                />
                {later}
            </div>
            <p className="ai-sends">{WHAT_IS_SENT}</p>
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

/** CHAT-28: what leaves this device with a question, said where the AI is set up. */
export const WHAT_IS_SENT =
    'Each question sends your AI where you are, what you have, the map’s pins, what’s in the room, the guide’s lines about it, your notes from every area, and the last messages of this chat. Notes that look like a key are left out, but GameSlate can’t spot every secret: don’t keep passwords or keys in notes.';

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
