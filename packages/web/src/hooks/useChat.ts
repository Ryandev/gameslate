import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { MapTrail } from '@gameslate/sdk';
import type { AskCompanion, ChatOptions, DisplayTurn, PanelId } from '../settings/appConfig.js';
import { chatKeyForGame, DisplayTurnSchema, readSaved } from '../settings/appConfig.js';
import type { CompletionRequest, CompletionResult } from '../chat/completion.js';
import { errorText } from '../chat/completion.js';
import { cleanPersistedTurns } from '../ai/llm.js';
import { useChatOff } from '../chat/chatOff.js';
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
    const [inputDraft, setInputDraft] = useState('');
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

/** The AI companion conversation for the current game. */
export function useChat(deps: ChatDeps) {
    const log = useChatLog(deps.gameId, deps.activePanel);
    const { chatTurns, setChatTurns, setStreaming } = log;
    /* the game a reply belongs to; a reply that lands after a game switch isn't shown */
    const activeGameId = () => deps.gameIdRef.current ?? deps.gameId;
    const stillOn = (gid: string | null) => deps.gameIdRef.current === gid;
    const stopper = useReplyStopper();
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
                fast: Boolean(deps.chatOptions.fastMode),
                skipActions: false,
                offMapTarget,
                signal: ctl.signal,
            });
            if (ctl.signal.aborted) return;
            if (result.trail) deps.broadcastTrail(result.trail);
            const doneTurns = [...nextTurns, replyTurn(result, tier)];
            if (stillOn(gid)) setChatTurns(doneTurns);
            if (gid) localStorage.setItem(chatKeyForGame(gid), JSON.stringify(doneTurns));
        } catch (err) {
            /* Recovered: stopped for a newer question, which has the chat now */
            if (ctl.signal.aborted) return;
            if (stillOn(gid)) {
                setChatTurns([
                    ...nextTurns,
                    { role: 'assistant', content: `Error: ${errorText(err)}` },
                ]);
            }
        } finally {
            if (stopper.end(ctl)) setStreaming(false);
        }
    };

    const askCompanion: AskCompanion = chatOff !== null ? () => Promise.resolve() : ask;

    /** Shows (and saves) a conversation without asking anything, then focuses the composer. */
    const showTurns = (turns: DisplayTurn[]) => {
        const gid = activeGameId();
        setChatTurns(turns);
        if (gid) localStorage.setItem(chatKeyForGame(gid), JSON.stringify(turns));
        window.setTimeout(() => log.composerInputRef.current?.focus(), 60);
    };

    const clearChat = () => {
        setChatTurns([]);
        localStorage.removeItem(chatKeyForGame(activeGameId()));
    };

    return { ...log, askCompanion, showTurns, clearChat };
}

export type Chat = ReturnType<typeof useChat>;
