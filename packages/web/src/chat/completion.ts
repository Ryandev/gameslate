import type {
    Catalogue,
    CustomMapPin,
    GameManifest,
    PackData,
    PackViews,
    GameState,
    HintGraph,
    MapLandmark,
    MapTrail,
    ObjectiveMeta,
    SessionEvent,
} from '@gameslate/sdk';
import { filterHintGraph, guard, variantShuffling } from '@gameslate/sdk';
import type { ChatOptions } from '../settings/appConfig.js';
import type { ChatTurn, ReplyAction } from '../ai/llm.js';
import {
    hasNeededLimit,
    limitExempt,
    LIMIT_NEEDED_MESSAGE,
    settingsProblem,
    type LlmSettings,
} from '../ai/ai-settings.js';
import { insecureServerProblem } from '../connection/secure-page.js';
import type { TokenUsage } from '../ai/ai-protocols.js';
import { limitMessage, limitState, type ReplyEnd, type UsageRecord } from '../ai/llm-usage.js';
import { sanitizeChatHistoryForLlm, stripTrailTagForDisplay } from '../ai/llm.js';
import { decodeDataEscapes, userTurnText, type Asked } from '../prompt/prompt-data.js';
import { buildSpoilerSafeSystemPrompt } from '../prompt/system-prompt.js';
import type { CategoryShown } from '../map/pinVisibility.js';
import { resolveTrailFromReplyOrQuery } from '../ai/reply-actions.js';
import { streamLlmReply } from '../ai/llm-stream.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';

export type HintTier = 1 | 2 | 3;

/** Everything about the current session an AI answer depends on. */
export interface CompletionContext {
    pack: PackData | undefined;
    /** the pack's views of the live state (the AI's progress facts), from the daemon */
    packViews: PackViews | null;
    manifest: GameManifest | null;
    hintGraph: HintGraph | null;
    gameState: GameState | null;
    events: SessionEvent[];
    diffRanks: Record<string, number> | undefined;
    /** the manifest's objectives (`objectivesById`); undefined until the manifest loads, when
     * no hint is offered (its gates can't be read) */
    objectives: ReadonlyMap<string, ObjectiveMeta> | undefined;
    manualDoneForGame: Set<string>;
    customPinsForGame: CustomMapPin[];
    chatOptions: ChatOptions;
    llmSettings: LlmSettings;
    /** this device's token count so far (SETTINGS-11) */
    aiUsage: UsageRecord;
    /** a reply's reported usage (null when the provider gave none) and how it ended */
    onReplyUsage: (usage: Partial<TokenUsage> | null, end: ReplyEnd) => void;
    now: () => Date;
    /** whether pins of this category may be offered (`categoryOfferedFor`) */
    categoryShown: CategoryShown;
    /** the game's spoiler level and reveals (SPOILERS-15) */
    spoilers: SpoilerScope;
}

export interface CompletionRequest {
    /** the question as the player sees it (pins named in it are matched as written) */
    prompt: string;
    /** who wrote it: a suggested question is sent as data after the core's lead (CHAT-10) */
    asked: Asked;
    tier: HintTier;
    priorTurns: ChatTurn[];
    onPartial?: (visibleText: string) => void;
    /** the map pin the question is about (never set for a general nudge) */
    focusedLandmark?: MapLandmark;
    fast?: boolean;
    /** answers with this model instead of the chosen one: the question asked again while that
     * one is busy, before the new choice has reached the page (SETTINGS-840) */
    model?: string | undefined;
    skipActions?: boolean;
    multiWayfind?: boolean;
    offMapTarget?: boolean;
    /** stops the reply (a newer question, or the chat closing) */
    signal?: AbortSignal;
}

export interface CompletionResult {
    cleanText: string;
    trail: MapTrail | null;
    /** the chip's words for a one-pin route (SPOILERS-63) */
    trailChip?: string;
    actions: ReplyAction[];
    metaNote?: string;
}

/** The registry's gated hints that match the live state, as offline answer text (null: none, or
 * no manifest loaded to read their objective gates by). */
export function offlineHintText(
    hintGraph: HintGraph | null,
    state: GameState | null,
    tier: HintTier,
    pack: {
        diffRanks: Record<string, number> | undefined;
        catalogue: Catalogue | undefined;
        objectives: ReadonlyMap<string, ObjectiveMeta> | undefined;
    },
): string | null {
    const matched =
        hintGraph && state && pack.objectives
            ? filterHintGraph(hintGraph, state, tier, {
                  shuffled: variantShuffling(state, pack.catalogue) !== 'plain',
                  difficultyRanks: pack.diffRanks,
                  objectives: pack.objectives,
              })
            : [];
    if (matched.length === 0) return null;
    return matched
        .map(h => h.availableTiers[tier] ?? h.availableTiers[2] ?? h.availableTiers[1])
        .join('\n\n');
}

/* The reply's \u escapes decoded first: a model may copy an id or label as the prompt's data
 * sections write it (CHAT-09), and the tags match pins by their real text. */
function resolveReply(ctx: CompletionContext, req: CompletionRequest, replyText: string) {
    return resolveTrailFromReplyOrQuery({
        pack: ctx.pack,
        replyText: decodeDataEscapes(replyText),
        userQuery: req.prompt,
        manifest: ctx.manifest,
        state: ctx.gameState,
        maxTier: req.tier,
        focusedLandmark: req.focusedLandmark,
        manualDoneForGame: ctx.manualDoneForGame,
        customPinsForGame: ctx.customPinsForGame,
        multiWayfind: req.multiWayfind,
        offMapTarget: req.offMapTarget,
        categoryShown: ctx.categoryShown,
        spoilers: ctx.spoilers,
    });
}

/** A resolved reply shaped by the chat options: trails only when drawn, actions unless skipped. */
function shapeResult(
    ctx: CompletionContext,
    req: CompletionRequest,
    reply: {
        trail: MapTrail | null;
        trailChip?: string;
        actions: ReplyAction[];
        cleanText: string;
        metaNote?: string;
    },
): CompletionResult {
    return {
        cleanText: reply.cleanText,
        trail: ctx.chatOptions.drawMapTrails ? reply.trail : null,
        ...(reply.trailChip !== undefined && ctx.chatOptions.drawMapTrails
            ? { trailChip: reply.trailChip }
            : {}),
        actions: req.skipActions ? [] : reply.actions,
        ...(reply.metaNote !== undefined ? { metaNote: reply.metaNote } : {}),
    };
}

/** CHAT-05: no AI to ask (no key, address or model): say so and where to set one, with the
 * registry's matching hints when there are any. */
function noAiReply(ctx: CompletionContext, req: CompletionRequest, problem: string) {
    const hint = offlineHintText(ctx.hintGraph, ctx.gameState, req.tier, {
        diffRanks: ctx.diffRanks,
        catalogue: ctx.pack?.catalogue,
        objectives: ctx.objectives,
    });
    const resolved = resolveReply(ctx, req, hint ?? '');
    const why = `${problem} Set one in Settings → Chat AI.`;
    const cleanText = hint ? `${hint}\n\n—\n${why}` : why;
    return shapeResult(ctx, req, {
        ...resolved,
        cleanText,
        ...(hint ? { metaNote: 'Offline Field Manual hint' } : {}),
    });
}

/** Streams the raw reply (trail tags included) from the device's AI, counting its tokens. */
async function streamReply(
    ctx: CompletionContext,
    req: CompletionRequest,
    systemPrompt: string,
): Promise<string> {
    let raw = '';
    /* counted however the reply ends: a stream that fails midway was still paid for */
    let usage: Partial<TokenUsage> | null = null;
    let completed = false;
    let started = false;
    const userMessage = userTurnText(req.prompt, req.asked);
    try {
        await streamLlmReply({
            settings: ctx.llmSettings,
            systemPrompt,
            history: req.priorTurns,
            userMessage,
            fast: req.fast,
            spend: { usage: ctx.aiUsage, now: ctx.now() },
            signal: req.signal,
            onChunk: delta => {
                raw += delta;
                req.onPartial?.(stripTrailTagForDisplay(raw));
            },
            onUsage: u => {
                usage = u;
            },
            onStarted: () => {
                started = true;
            },
        });
        completed = true;
    } finally {
        /* what goes out: the last turns as sent, suggested ones as data */
        const history = sanitizeChatHistoryForLlm(req.priorTurns).map(t => t.content);
        const sent = [systemPrompt, ...history, userMessage];
        /* estimated only for a reply the AI answered (it finished, or sent text) and that may
         * charge; one that began and
         * then failed is left uncounted */
        const answered = completed || raw !== '';
        const estimate = answered && !limitExempt(ctx.llmSettings);
        /* a question turned away before any answer used nothing (SETTINGS-11); one the player
         * stopped was sent, and may be charged */
        if (completed || started || req.signal?.aborted)
            ctx.onReplyUsage(usage, {
                completed,
                ...(estimate ? { estimatedTokens: textTokens([...sent, raw]) } : {}),
            });
    }
    return raw;
}

/* About four characters a token in English text: a stated estimate for a reply whose AI
 * reported no size, so a limit still counts it (SETTINGS-11). */
const CHARS_PER_TOKEN = 4;
const textTokens = (texts: string[]): number =>
    Math.ceil(texts.reduce((n, t) => n + t.length, 0) / CHARS_PER_TOKEN);

async function liveReply(
    ctx: CompletionContext,
    req: CompletionRequest,
    {
        manifest,
        state,
        nearNote,
    }: { manifest: GameManifest; state: GameState; nearNote: string | null },
): Promise<CompletionResult> {
    const systemPrompt = buildSpoilerSafeSystemPrompt({
        pack: ctx.pack,
        progressFacts: ctx.packViews?.facts,
        manifest,
        hintGraph: ctx.hintGraph,
        state,
        recentEvents: ctx.events,
        maxTier: req.tier,
        allowMapTrail: ctx.chatOptions.drawMapTrails,
        includeReplyActions: !req.skipActions,
        focusedLandmark: req.focusedLandmark,
        manualDoneForGame: ctx.manualDoneForGame,
        customPinsForGame: ctx.customPinsForGame,
        categoryShown: ctx.categoryShown,
        spoilers: ctx.spoilers,
    });
    const raw = await streamReply(ctx, req, systemPrompt);
    guard(raw.trim(), 'AI stream returned empty output — please try again.');
    const resolved = resolveReply(ctx, req, raw);
    guard(resolved.cleanText.trim(), 'AI reply contained no visible text — please try again.');
    /* CHAT-04: a model that writes no reply tags (or broken ones) still answers: no actions */
    return shapeResult(ctx, req, { ...resolved, ...(nearNote ? { metaNote: nearNote } : {}) });
}

/**
 * One AI answer about the live game, from the device's own AI. With none set up, the answer says
 * so (with the registry's offline hints); at the player's limit it stops, saying why.
 */
export async function runCompletion(
    saved: CompletionContext,
    req: CompletionRequest,
): Promise<CompletionResult> {
    const ctx =
        req.model === undefined
            ? saved
            : { ...saved, llmSettings: { ...saved.llmSettings, model: req.model } };
    const problem = settingsProblem(ctx.llmSettings);
    if (problem) return noAiReply(ctx, req, problem);
    /* PAIRING-38: said first, in place of a network error: no limit or state would let it through */
    const unreachable = insecureServerProblem(ctx.llmSettings);
    if (unreachable) return { cleanText: unreachable, trail: null, actions: [] };
    /* SETTINGS-36: said here in the player's words; the request door refuses it anyway */
    if (!hasNeededLimit(ctx.llmSettings)) {
        return { cleanText: LIMIT_NEEDED_MESSAGE, trail: null, actions: [] };
    }
    const limit = limitState(ctx.aiUsage, ctx.llmSettings, ctx.now());
    if (limit.status === 'reached') {
        return { cleanText: limitMessage(limit) ?? '', trail: null, actions: [] };
    }
    if (!ctx.manifest || !ctx.gameState) {
        return { cleanText: 'Waiting for active game state…', trail: null, actions: [] };
    }
    return liveReply(ctx, req, {
        manifest: ctx.manifest,
        state: ctx.gameState,
        nearNote: limitMessage(limit),
    });
}

/** An error's message for showing in a chat bubble or card. */
export function errorText(err: unknown): string {
    if (
        typeof err === 'object' &&
        err !== null &&
        'message' in err &&
        typeof err.message === 'string'
    ) {
        return err.message;
    }
    return String(err);
}
