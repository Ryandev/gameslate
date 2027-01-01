import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { MapTrail } from '@mabelguide/sdk';
import type {
    AskCompanion,
    AskOptions,
    ChatOptions,
    DisplayTurn,
    PanelId,
} from '../settings/appConfig.js';
import { chatKeyForGame, DisplayTurnSchema, readSaved } from '../settings/appConfig.js';
import type { CompletionRequest, CompletionResult } from '../chat/completion.js';
import { errorText } from '../chat/completion.js';
import { AiBusyError, type BusyModel } from '../ai/ai-busy.js';
import { cleanPersistedTurns } from '../ai/llm.js';
import { useChatOff } from '../chat/chatOff.js';
import { forgetDraft, keptDraft } from '../chat/draftKept.js';
import { useReloadHold } from '../session/reloadHold.js';

export interface ChatDeps {
    gameId: string | null;
    gameIdRef: MutableRefObject<string | null>;
    chatOptions: ChatOptions;
    complete: (req: CompletionRequest) => Promise<CompletionResult>;
    broadcastTrail: (trail: MapTrail | null) => void;
    chatEnabled: boolean;
    activePanel: PanelId;
    setActivePanel: (panel: PanelId) => void;
}

/* One unreadable turn (an older format, a hand edit) is dropped, not the whole conversation. */
function savedTurns(raw: unknown): DisplayTurn[] {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap(t => {
        const r = DisplayTurnSchema.safeParse(t);
        return r.success ? [r.data] : [];
    });
}

/** Turns saved for a game, minus any left half-finished (a reply that never completed). */
function loadTurns(gameId: string | null): DisplayTurn[] {
    if (!gameId) return [];
    const key = chatKeyForGame(gameId);
    const raw = readSaved(key);
    const cleaned = cleanPersistedTurns(savedTurns(raw));
    if (!Array.isArray(raw) || cleaned.length !== raw.length) {
        localStorage.setItem(key, JSON.stringify(cleaned));
    }
    return cleaned;
}

/** The chat log, kept per game, and the composer. */
function useChatLog(gameId: string | null, activePanel: PanelId) {
    const [chatTurns, setChatTurns] = useState<DisplayTurn[]>(() =>
        gameId ? cleanPersistedTurns(savedTurns(readSaved(chatKeyForGame(gameId)))) : [],
    );
    const [inputDraft, setInputDraft] = useState(keptDraft);
    /* for this one load: cleared here, not as it is read, for StrictMode reads it twice */
    useEffect(forgetDraft, []);
    const [streaming, setStreaming] = useState(false);
    /* a reload for a new web app waits for an answer arriving or a question not yet sent (SHELL-65) */
    useReloadHold(streaming || inputDraft.trim() !== '');
    const chatLogRef = useRef<HTMLDivElement | null>(null);
    const composerInputRef = useRef<HTMLInputElement | null>(null);
    useEffect(() => setChatTurns(loadTurns(gameId)), [gameId]);
    useEffect(() => {
        if (chatLogRef.current) chatLogRef.current.scrollTop = chatLogRef.current.scrollHeight;
    }, [chatTurns, activePanel]);
    return {
        chatTurns,
        setChatTurns,
        inputDraft,
        setInputDraft,
        streaming,
        setStreaming,
        chatLogRef,
        composerInputRef,
    };
}

const replyTurn = (result: CompletionResult, tier: DisplayTurn['tier']): DisplayTurn => ({
    role: 'assistant',
    content: result.cleanText,
    tier,
    metaNote: result.metaNote,
    trailLabel: result.trailChip ?? result.trail?.label,
    actions: result.actions,
});

/** The reply being streamed: a newer question or the chat going away stops it. */
function useReplyStopper() {
    const inFlight = useRef<AbortController | null>(null);
    useEffect(() => () => inFlight.current?.abort(), []);
    return {
        /** stops the reply before, and gives this one its own stop */
        begin: () => {
            inFlight.current?.abort();
            const ctl = new AbortController();
            inFlight.current = ctl;
            return ctl;
        },
        /** true when this was still the latest reply */
        end: (ctl: AbortController) => {
            const latest = inFlight.current === ctl;
            if (latest) inFlight.current = null;
            return latest;
        },
    };
}

/** A question the model was too busy to answer (SETTINGS-840), kept to be asked again. */
interface BusyQuestion {
    model: BusyModel;
    prompt: string;
    opts: AskOptions;
}

/** The question waiting for a busy model, until it is asked again or the game changes. */
function useBusyQuestion(gameId: string | null) {
    const [busy, setBusy] = useState<BusyQuestion | null>(null);
    useEffect(() => setBusy(null), [gameId]);
    /** asks it again, with another model when one is given */
    const askWith = (ask: AskCompanion, turns: DisplayTurn[], model: string | undefined) => {
        if (busy === null) return;
        /* the turns on the page hold what the question was first asked on (a Map Nudge's); `ask`
         * takes the unanswered question itself off their end, and shows its own failure */
        void ask(busy.prompt, { ...busy.opts, baseTurns: turns, model });
    };
    return { busy, setBusy, askWith };
}

/* a model named for a question answers it, not the fast one (SETTINGS-840) */
const isFast = (options: ChatOptions, asked: AskOptions): boolean =>
    Boolean(options.fastMode) && asked.model === undefined;

/** What the page holds once an ask has failed: the error as its answer, or, from a busy model, the
 * question alone, for the card that asks it again. */
function afterFailure(err: unknown, turns: DisplayTurn[], asked: Omit<BusyQuestion, 'model'>) {
    if (err instanceof AiBusyError) return { turns, busy: { ...asked, model: err.busy } };
    const answer: DisplayTurn = { role: 'assistant', content: `Error: ${errorText(err)}` };
    return { turns: [...turns, answer], busy: null };
}

/** The AI companion conversation for the current game. */
export function useChat(deps: ChatDeps) {
    const log = useChatLog(deps.gameId, deps.activePanel);
    const { chatTurns, setChatTurns, setStreaming } = log;
    /* the game a reply belongs to; a reply that lands after a game switch isn't shown */
    const activeGameId = () => deps.gameIdRef.current ?? deps.gameId;
    const stillOn = (gid: string | null) => deps.gameIdRef.current === gid;
    const stopper = useReplyStopper();
    const { busy, setBusy, askWith } = useBusyQuestion(deps.gameId);
    /* the demo page's chat is off (DEMO-06): every ask button in the app lands here, so none of them
     * posts a turn that would point at a setup the page has no field for */
    const chatOff = useChatOff();

    const ask: AskCompanion = async (promptText, opts = {}) => {
        const {
            tier: tierOverride,
            landmark: focusedLandmark,
            baseTurns: baseTurnsOverride,
            offMapTarget,
            asked = 'suggested',
        } = opts;
        const gid = activeGameId();
        const tier = tierOverride ?? deps.chatOptions.hintTier;
        const baseTurns = cleanPersistedTurns(baseTurnsOverride ?? chatTurns);
        const nextTurns: DisplayTurn[] = [
            ...baseTurns,
            { role: 'user', content: promptText, tier, asked },
        ];
        setChatTurns(nextTurns);
        if (deps.chatEnabled && deps.activePanel !== 'chat') deps.setActivePanel('chat');
        const ctl = stopper.begin();
        setBusy(null);
        setStreaming(true);
        setChatTurns([...nextTurns, { role: 'assistant', content: '…' }]);
        try {
            const result = await deps.complete({
                prompt: promptText,
                asked,
                tier,
                priorTurns: baseTurns,
                onPartial: partial => {
                    if (stillOn(gid)) {
                        setChatTurns([
                            ...nextTurns,
                            { role: 'assistant', content: partial || '…' },
                        ]);
                    }
                },
                focusedLandmark,
                fast: isFast(deps.chatOptions, opts),
                skipActions: false,
                offMapTarget,
                model: opts.model,
                signal: ctl.signal,
            });
            if (ctl.signal.aborted) return;
            if (result.trail) deps.broadcastTrail(result.trail);
            const doneTurns = [...nextTurns, replyTurn(result, tier)];
            if (stillOn(gid)) setChatTurns(doneTurns);
            if (gid) localStorage.setItem(chatKeyForGame(gid), JSON.stringify(doneTurns));
        } catch (err) {
            /* Recovered: stopped for a newer question, or another game's, which has the chat now */
            if (ctl.signal.aborted || !stillOn(gid)) return;
            /* Recovered: the page shows the failure under the question */
            const after = afterFailure(err, nextTurns, { prompt: promptText, opts });
            setChatTurns(after.turns);
            setBusy(after.busy);
        } finally {
            if (stopper.end(ctl)) setStreaming(false);
        }
    };

    const askCompanion: AskCompanion = chatOff !== null ? () => Promise.resolve() : ask;

    const askAgain = (model?: string) => askWith(askCompanion, chatTurns, model);

    /** Shows (and saves) a conversation without asking anything, then focuses the composer. */
    const showTurns = (turns: DisplayTurn[]) => {
        const gid = activeGameId();
        setChatTurns(turns);
        setBusy(null);
        if (gid) localStorage.setItem(chatKeyForGame(gid), JSON.stringify(turns));
        window.setTimeout(() => log.composerInputRef.current?.focus(), 60);
    };

    const clearChat = () => {
        setChatTurns([]);
        setBusy(null);
        localStorage.removeItem(chatKeyForGame(activeGameId()));
    };

    return { ...log, askCompanion, showTurns, clearChat, busy: busy?.model ?? null, askAgain };
}

export type Chat = ReturnType<typeof useChat>;
