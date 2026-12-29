/* The card for a model too busy to answer (SETTINGS-840), in Settings → Chat AI and in Chat. */
import { useEffect, useState } from 'react';
import { busyTitle, busyWords, type BusyModel } from '../ai/ai-busy.js';
import { otherSuggested, type OfferedModel } from '../ai/ai-models.js';
import type { LlmSettings } from '../ai/ai-settings.js';
import { listModels, type FetchFn, type ModelList } from '../ai/llm-stream.js';
import type { Chat } from '../hooks/useChat.js';
import { useLatest } from '../hooks/useLatest.js';

/** The model to offer meanwhile: a suggestion the provider's list has. None once the settings are
 * for another AI, or when the busy model was Fast responses' own, which choosing a model doesn't
 * change. */
function offerFor(
    busy: BusyModel,
    s: LlmSettings,
    models: ModelList | null,
): OfferedModel | undefined {
    if (models?.kind !== 'listed') return undefined;
    if (busy.kind !== s.kind || busy.model !== s.model.trim()) return undefined;
    return otherSuggested(s.kind, models.ids, busy.model);
}

export function AiBusyCard(props: {
    busy: BusyModel;
    settings: LlmSettings;
    models: ModelList | null;
    onUse: (model: string) => void;
    onTryAgain: () => void;
}) {
    const { busy } = props;
    const other = offerFor(busy, props.settings, props.models);
    return (
        <div className="ai-busy" role="status">
            <p className="ai-busy-title">{busyTitle(busy)}</p>
            <p className="ai-busy-words">{busyWords(busy)}</p>
            {other !== undefined && (
                <button
                    type="button"
                    className="ai-wide-btn is-main"
                    onClick={() => props.onUse(other.id)}
                >
                    Use {other.short} for now
                </button>
            )}
            <button type="button" className="ai-wide-btn" onClick={props.onTryAgain}>
                Try again
            </button>
        </div>
    );
}

/** The card under a question Chat got no answer to. Chat holds no model list, so the card asks for
 * it, a request that costs nothing, before it offers another model. */
export function ChatBusy(props: {
    busy: BusyModel;
    settings: LlmSettings;
    onChangeSettings: (next: LlmSettings) => void;
    askAgain: (model?: string) => void;
    fetchFn?: FetchFn;
}) {
    const { settings, askAgain } = props;
    const [models, setModels] = useState<ModelList | null>(null);
    const latest = useLatest({ settings, fetchFn: props.fetchFn });
    useEffect(() => {
        let live = true;
        /* it says a failure in its answer, never by throwing */
        void listModels(latest.current.settings, latest.current.fetchFn).then(list => {
            if (live) setModels(list);
        });
        return () => {
            live = false;
        };
    }, [latest]);
    return (
        <AiBusyCard
            busy={props.busy}
            settings={settings}
            models={models}
            onUse={model => {
                props.onChangeSettings({ ...settings, model });
                askAgain(model);
            }}
            onTryAgain={() => askAgain()}
        />
    );
}

/** The card while the last question met a busy model; nothing otherwise. */
export function ChatBusySlot(props: {
    chat: Pick<Chat, 'busy' | 'askAgain'>;
    prefs: { llmSettings: LlmSettings; setLlmSettings: (next: LlmSettings) => void };
}) {
    const { chat, prefs } = props;
    if (chat.busy === null) return null;
    return (
        <ChatBusy
            busy={chat.busy}
            settings={prefs.llmSettings}
            onChangeSettings={prefs.setLlmSettings}
            askAgain={chat.askAgain}
        />
    );
}
