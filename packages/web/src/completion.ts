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
    ServerLlmQuota,
    ServerLlmStatus,
    SessionEvent,
} from '@gameslate/sdk';
import { filterHintGraph, variantShuffling } from '@gameslate/sdk';
import type { ChatOptions } from './appConfig.js';
import type { ChatTurn, LlmSettings, ReplyAction } from './llm.js';
import { stripTrailTagForDisplay } from './llm.js';
import { buildSpoilerSafeSystemPrompt } from './system-prompt.js';
import type { CategoryShown } from './pinVisibility.js';
import { resolveTrailFromReplyOrQuery } from './reply-actions.js';
import {
    formatQuotaWait,
    LlmRateLimitError,
    streamLlmReply,
    streamServerLlmReply,
} from './llm-stream.js';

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
    serverLlm: ServerLlmStatus;
    pairingToken: string;
    onQuotaUpdate: (quota: ServerLlmQuota) => void;
    /** whether pins of this category may be offered (`categoryOfferedFor`) */
    categoryShown: CategoryShown;
}

export interface CompletionRequest {
    prompt: string;
    tier: HintTier;
    priorTurns: ChatTurn[];
    onPartial?: (visibleText: string) => void;
    /** the map pin the question is about (never set for a general nudge) */
    focusedLandmark?: MapLandmark;
    fast?: boolean;
    skipActions?: boolean;
    multiWayfind?: boolean;
    offMapTarget?: boolean;
}

export interface CompletionResult {
    cleanText: string;
    trail: MapTrail | null;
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

/** Why server Claude can't answer right now (its quota is blocked), or null when it can. */
export function quotaBlockedMessage(serverLlm: ServerLlmStatus, now: number): string | null {
    const quota = serverLlm.quota;
    if (quota?.status !== 'rate_limited' || !quota.blockedUntil || now >= quota.blockedUntil) {
        return null;
    }
    const acct = serverLlm.account ? `Claude (${serverLlm.account})` : 'Server Claude';
    const win = quota.limitingWindow ?? '5-hour';
    const pct = (u: number | undefined) => (u !== undefined ? `${Math.round(u * 100)}%` : null);
    const u5 = pct(quota.utilization5h);
    const u7 = pct(quota.utilization7d);
    const usageNote = u5 && u7 ? ` (5h: ${u5}, 7d: ${u7})` : u5 ? ` (${u5})` : '';
    return `${acct} has reached its ${win} usage limit${usageNote} and resets in ${formatQuotaWait(quota.blockedUntil)}. Add a custom API key in Settings → Custom key to keep chatting right away.`;
}

function resolveReply(ctx: CompletionContext, req: CompletionRequest, replyText: string) {
    return resolveTrailFromReplyOrQuery({
        pack: ctx.pack,
        replyText,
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
    });
}

/** A resolved reply shaped by the chat options: trails only when drawn, actions unless skipped. */
function shapeResult(
    ctx: CompletionContext,
    req: CompletionRequest,
    reply: { trail: MapTrail | null; actions: ReplyAction[]; cleanText: string; metaNote?: string },
): CompletionResult {
    return {
        cleanText: reply.cleanText,
        trail: ctx.chatOptions.drawMapTrails ? reply.trail : null,
        actions: req.skipActions ? [] : reply.actions,
        ...(reply.metaNote !== undefined ? { metaNote: reply.metaNote } : {}),
    };
}

/** Server Claude is rate limited: answer from the offline hints, saying why. */
function rateLimitedReply(ctx: CompletionContext, req: CompletionRequest, reason: string) {
    const hint = offlineHintText(ctx.hintGraph, ctx.gameState, req.tier, {
        diffRanks: ctx.diffRanks,
        catalogue: ctx.pack?.catalogue,
        objectives: ctx.objectives,
    });
    const resolved = resolveReply(ctx, req, hint ?? '');
    const cleanText = hint ? `${hint}\n\n—\n${reason}` : reason;
    const metaNote = hint
        ? 'Rate limit active · Offline Field Manual hint'
        : 'Claude usage limit active';
    return shapeResult(ctx, req, { ...resolved, cleanText, metaNote });
}

/** No AI configured at all: the registry's hints are the answer. */
function offlineReply(ctx: CompletionContext, req: CompletionRequest) {
    const hint =
        offlineHintText(ctx.hintGraph, ctx.gameState, req.tier, {
            diffRanks: ctx.diffRanks,
            catalogue: ctx.pack?.catalogue,
            objectives: ctx.objectives,
        }) ?? 'No gated hint matched your current flags yet.';
    const resolved = resolveReply(ctx, req, hint);
    return shapeResult(ctx, req, { ...resolved, metaNote: 'Offline Field Manual hint' });
}

/** Streams the raw reply (trail tags included) from server Claude or the browser's own key. */
async function streamReply(
    ctx: CompletionContext,
    req: CompletionRequest,
    systemPrompt: string,
    useServer: boolean,
): Promise<string> {
    let raw = '';
    const onChunk = (delta: string) => {
        raw += delta;
        req.onPartial?.(stripTrailTagForDisplay(raw));
    };
    const common = {
        systemPrompt,
        history: req.priorTurns,
        userMessage: req.prompt,
        fast: req.fast,
        onChunk,
    };
    if (useServer) {
        await streamServerLlmReply({
            ...common,
            pairingToken: ctx.pairingToken || undefined,
            onQuotaUpdate: ctx.onQuotaUpdate,
        });
    } else {
        await streamLlmReply({ ...common, settings: ctx.llmSettings });
    }
    return raw;
}

async function liveReply(
    ctx: CompletionContext,
    req: CompletionRequest,
    {
        manifest,
        state,
        useServer,
    }: { manifest: GameManifest; state: GameState; useServer: boolean },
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
    });
    let raw: string;
    try {
        raw = await streamReply(ctx, req, systemPrompt, useServer);
    } catch (err) {
        if (useServer && err instanceof LlmRateLimitError)
            return rateLimitedReply(ctx, req, err.message);
        throw err;
    }
    if (!raw.trim()) throw new Error('AI stream returned empty output — please try again.');
    const resolved = resolveReply(ctx, req, raw);
    if (!resolved.cleanText.trim()) {
        throw new Error('AI reply contained no visible text — please try again.');
    }
    return shapeResult(ctx, req, resolved);
}

/**
 * One AI answer about the live game. A browser API key wins over server Claude; with neither, or
 * while server Claude's quota is blocked, the answer comes from the registry's offline hints.
 */
export async function runCompletion(
    ctx: CompletionContext,
    req: CompletionRequest,
): Promise<CompletionResult> {
    const useBrowserKey = ctx.llmSettings.apiKey.trim().length > 0;
    const useServer = ctx.serverLlm.available && !useBrowserKey;
    /* pre-flight: don't send a request server Claude will refuse */
    const blocked = useServer ? quotaBlockedMessage(ctx.serverLlm, Date.now()) : null;
    if (blocked) return rateLimitedReply(ctx, req, blocked);
    if (!useServer && !useBrowserKey) return offlineReply(ctx, req);
    if (!ctx.manifest || !ctx.gameState) {
        return { cleanText: 'Waiting for active game state…', trail: null, actions: [] };
    }
    return liveReply(ctx, req, { manifest: ctx.manifest, state: ctx.gameState, useServer });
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
