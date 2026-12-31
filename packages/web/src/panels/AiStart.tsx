/* Settings → Chat AI, once the steps are done: Start chatting, a test, and the busy model's card
 * (SETTINGS-16, 840, 841). */
import { useRef, useState } from 'react';
import type { LlmSettings } from '../ai/ai-settings.js';
import { testConnection, type FetchFn, type ModelList, type TestResult } from '../ai/llm-stream.js';
import type { UsageRecord } from '../ai/llm-usage.js';
import type { OnReplyUsage } from '../ai/reply-count.js';
import { AiBusyCard } from './AiBusyCard.js';
import { useFocusKept } from './AiStep.js';

export interface AiStartProps {
    settings: LlmSettings;
    usage: UsageRecord;
    models: ModelList | null;
    fetchFn: FetchFn;
    /** every step has its answer */
    done: boolean;
    /** false while no game runs: Chat is a page of the running game */
    gameRunning: boolean;
    /** hands on anything still being typed, and gives the settings to test */
    commit: () => LlmSettings;
    onChangeSettings: (next: LlmSettings) => void;
    /** counts the test question like any reply (SETTINGS-11) */
    onReplyUsage: OnReplyUsage;
    onStartChat: () => void;
    /** the player hid Chat: Start chatting is not drawn (SETTINGS-868) */
    chatTabHidden: boolean;
}

/** One short question, asked only when the player taps: "Connected", or the provider's own words.
 * An answer is shown only while the settings are still the ones it tested. */
function useTest(props: AiStartProps) {
    const [run, setRun] = useState<{ of: string; result: 'testing' | TestResult } | null>(null);
    const shown = run && run.of === JSON.stringify(props.settings) ? run.result : null;
    const start = (tested: LlmSettings) => {
        const of = JSON.stringify(tested);
        setRun({ of, result: 'testing' });
        const spend = { usage: props.usage, now: new Date(), count: props.onReplyUsage };
        /* it says a failure in its answer, never by throwing */
        void testConnection(tested, spend, props.fetchFn).then(result => {
            setRun(prev => (prev?.of === of ? { of, result } : prev));
        });
    };
    return { shown, start };
}

function TestAnswer({ result }: { result: 'testing' | TestResult | null }) {
    if (result === null || result === 'testing') return null;
    return (
        <span className={`ai-test-result ${result.ok ? 'is-ok' : 'is-error'}`} role="status">
            {result.ok ? 'Connected' : result.message}
        </span>
    );
}

function TestQuestion({
    shown,
    onTest,
}: {
    shown: 'testing' | TestResult | null;
    onTest: () => void;
}) {
    const asking = shown === 'testing';
    return (
        <div className="ai-links">
            {/* never `disabled` while it asks: a browser takes the focus off a disabled button */}
            <button
                type="button"
                className="text-link-btn"
                aria-disabled={asking}
                onClick={asking ? undefined : onTest}
            >
                {asking ? 'Asking…' : 'Ask it a test question'}
            </button>
            <TestAnswer result={shown} />
        </div>
    );
}

export function AiStart(props: AiStartProps) {
    const { settings: s, done } = props;
    const { shown, start } = useTest(props);
    const root = useRef<HTMLDivElement>(null);
    /* the card and the button change places here, with no render of the whole setup */
    useFocusKept(root);
    const busy = shown !== null && shown !== 'testing' && !shown.ok ? shown.busy : undefined;
    /* in place of Start chatting: the card says what to do first */
    if (busy !== undefined)
        return (
            <div ref={root}>
                <AiBusyCard
                    busy={busy}
                    settings={s}
                    models={props.models}
                    onUse={model => {
                        const next = { ...s, model };
                        props.onChangeSettings(next);
                        start(next);
                    }}
                    onTryAgain={() => start(s)}
                />
            </div>
        );
    return (
        <div className="ai-start-block" ref={root}>
            {!props.chatTabHidden && (
                <>
                    <button
                        type="button"
                        className="ai-wide-btn ai-start is-main"
                        disabled={!done}
                        onClick={() => {
                            /* saving what was typed is all that is wanted here */
                            void props.commit();
                            props.onStartChat();
                        }}
                    >
                        Start chatting
                    </button>
                    {done && !props.gameRunning && (
                        <p className="ai-small">Chat opens once a game is running.</p>
                    )}
                </>
            )}
            {done && <TestQuestion shown={shown} onTest={() => start(props.commit())} />}
        </div>
    );
}
