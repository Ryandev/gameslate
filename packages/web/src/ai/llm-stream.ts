import { guard } from '@gameslate/sdk';
import { z } from 'zod';
import {
    AI_KIND_INFO,
    hideKey,
    keyedHeaders,
    modelFor,
    type AiEndpoint,
    type LlmSettings,
    type SpendCheck,
} from './ai-settings.js';
import {
    chatRequest,
    modelsRequest,
    parseEvent,
    parseModelList,
    parseModelPrices,
    providerErrorText,
    testRequest,
    type FreeProviderRequest,
    type ProviderRequest,
    type StreamEvent,
    type TokenUsage,
} from './ai-protocols.js';
import type { ModelPrice } from './ai-prices.js';
import {
    AiBusyError,
    firstWordsMs,
    FREE_REQUEST_MS,
    isBusyStatus,
    patience,
    providerName,
    type BusyModel,
    type Patience,
} from './ai-busy.js';
import { sanitizeChatHistoryForLlm, type ChatTurn } from './llm.js';

/*
 * Calls from this device straight to its chosen AI (CHAT-03): the streamed chat reply, the Test
 * button, the model list and the provider's own usage figures. Nothing goes through the PC.
 * Every message a failure shows has the key taken out first (SETTINGS-28).
 */

export type FetchFn = typeof fetch;

const BAD_LINE_SHOWN = 80;

/** The SSE `data:` payload of one line of a stream: none for comments, blanks and [DONE]; a
 * data line that isn't JSON throws (lines arrive whole, so it isn't a partial one). */
export function ssePayload(rawLine: string): unknown {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return undefined;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return undefined;
    try {
        return JSON.parse(payload);
    } catch {
        throw new Error(`The AI sent a line that isn't JSON: ${payload.slice(0, BAD_LINE_SHOWN)}`);
    }
}

/** Splits a byte stream into lines (the last one may lack a newline) and hands each payload on;
 * each starts the wait for the first words again (a keep-alive comment doesn't). */
async function consumeSse(
    resp: Response,
    limit: Patience,
    onPayload: (payload: unknown) => void,
): Promise<void> {
    if (!resp.body) return;
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    const processLine = (line: string): void => {
        const payload = ssePayload(line);
        if (payload === undefined) return;
        limit.heard();
        onPayload(payload);
    };
    try {
        for (;;) {
            const { value, done } = await limit.wait(reader.read());
            if (done) {
                buf += decoder.decode();
                if (buf.trim()) processLine(buf);
                return;
            }
            buf += decoder.decode(value, { stream: true });
            let nl = buf.indexOf('\n');
            while (nl !== -1) {
                processLine(buf.slice(0, nl));
                buf = buf.slice(nl + 1);
                nl = buf.indexOf('\n');
            }
        }
    } catch (err) {
        /* stop the download; the error that stopped reading is the one reported, so a failure
         * to cancel (the stream already closed) adds nothing */
        reader.cancel().catch(() => undefined);
        throw err;
    }
}

const originOf = (url: string) => {
    try {
        return new URL(url).origin;
    } catch {
        /* Recovered: an unparseable address stands for itself in the error text, so it is returned as given. */
        return url;
    }
};

/** A request sent; a network failure (unreachable, refused by CORS) says where it was going. */
async function send(
    fetchFn: FetchFn,
    req: ProviderRequest | FreeProviderRequest,
    signal?: AbortSignal,
): Promise<Response> {
    try {
        return await fetchFn(req.url, {
            method: 'body' in req ? 'POST' : req.method,
            headers: req.headers,
            ...('body' in req ? { body: JSON.stringify(req.body) } : {}),
            signal,
            /* a redirect would take the key's headers to an address keyedHeaders never checked
             * (SETTINGS-25): a provider's API doesn't redirect, so one is refused */
            redirect: 'error',
        });
    } catch (err) {
        if (signal?.aborted) throw err;
        const why = err instanceof Error ? err.message : String(err);
        throw new Error(
            `Couldn't reach ${originOf(req.url)} (${why}). Check the address, and that the server lets GameSlate in: see "How to set this up" in Settings → Chat AI.`,
        );
    }
}

/** The usage a reply reported, merged across its events (Anthropic reports it in two). */
function mergeUsage(prev: Partial<TokenUsage> | null, next: Partial<TokenUsage>) {
    return { ...prev, ...next };
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Streams one reply; resolves to the usage the provider reported, or null when it gave none.
 * A failure rejects with the key taken out of its message. */
export async function streamLlmReply(params: StreamParams): Promise<Partial<TokenUsage> | null> {
    try {
        return await streamUnscrubbed(params);
    } catch (err) {
        if (params.signal?.aborted || err instanceof AiBusyError) throw err;
        throw new Error(hideKey(params.settings, messageOf(err)));
    }
}

interface StreamParams {
    settings: LlmSettings;
    systemPrompt: string;
    history: ChatTurn[];
    userMessage: string;
    fast?: boolean;
    /** this device's count, for the limit check at the door (SETTINGS-36) */
    spend: SpendCheck;
    onChunk: (delta: string) => void;
    /** the usage so far, each time more arrives: a reply that fails midway still has a count */
    onUsage?: (usage: Partial<TokenUsage>) => void;
    /** the AI took the question: something came that isn't a refusal, maybe before any text */
    onStarted?: () => void;
    signal?: AbortSignal;
    fetchFn?: FetchFn;
}

async function streamUnscrubbed(params: StreamParams): Promise<Partial<TokenUsage> | null> {
    const { settings, signal } = params;
    const req = chatRequest(settings, {
        systemPrompt: params.systemPrompt,
        turns: [
            ...sanitizeChatHistoryForLlm(params.history).map(t => ({
                role: t.role,
                content: t.content,
            })),
            { role: 'user', content: params.userMessage },
        ],
        fast: Boolean(params.fast),
        spend: params.spend,
    });
    let usage: Partial<TokenUsage> | null = null;
    const busy = { kind: settings.kind, model: modelFor(settings, Boolean(params.fast)) };
    const { onStarted, fetchFn = fetch } = params;
    await streamEvents({ settings, req, busy, fetchFn, signal, onStarted }, event => {
        if ('usage' in event) {
            usage = mergeUsage(usage, event.usage);
            params.onUsage?.(usage);
        } else params.onChunk(event.text);
    });
    return usage;
}

interface StreamCall {
    settings: LlmSettings;
    req: ProviderRequest;
    /** what is busy when the provider turns the request away, or says nothing (SETTINGS-839) */
    busy: BusyModel;
    fetchFn: FetchFn;
    signal?: AbortSignal | undefined;
    onStarted?: (() => void) | undefined;
}

/** Sends a request that streams and hands on its text and usage; a refusal, an error in the
 * stream, or silence for too long before the first words throws. */
async function streamEvents(
    { settings, req, busy, fetchFn, signal, onStarted }: StreamCall,
    onEvent: (event: { text: string } | { usage: Partial<TokenUsage> }) => void,
): Promise<void> {
    const limit = patience(firstWordsMs(settings.kind), () => new AiBusyError(busy), signal);
    const handle = (event: StreamEvent) => {
        if (!event) return;
        if ('error' in event) throw event.busy ? new AiBusyError(busy) : new Error(event.error);
        if ('text' in event) limit.enough();
        onEvent(event);
    };
    try {
        const resp = await limit.wait(send(fetchFn, req, limit.signal));
        if (isBusyStatus(resp.status)) throw new AiBusyError(busy);
        const failure = resp.ok
            ? ''
            : providerErrorText(resp.status, await limit.wait(resp.text()));
        guard(resp.ok, () => failure);
        await consumeSse(resp, limit, payload => {
            /* first, so an error in it throws before it counts as a start */
            parseEvent(settings, payload).forEach(handle);
            onStarted?.();
        });
    } finally {
        limit.enough();
    }
}

/** `busy` when the model can't answer now: the settings are fine (SETTINGS-840). */
export type TestResult = { ok: true } | { ok: false; message: string; busy?: BusyModel };

/** SETTINGS-16: one short request; "Connected", or the provider's own words. */
export async function testConnection(
    s: LlmSettings,
    spend: SpendCheck,
    fetchFn: FetchFn = fetch,
): Promise<TestResult> {
    const result = await testUnscrubbed(s, spend, fetchFn);
    return result.ok ? result : { ...result, message: hideKey(s, result.message) };
}

async function testUnscrubbed(
    s: LlmSettings,
    spend: SpendCheck,
    fetchFn: FetchFn,
): Promise<TestResult> {
    try {
        let text = '';
        const busy = { kind: s.kind, model: modelFor(s, false) };
        await streamEvents({ settings: s, req: testRequest(s, spend), busy, fetchFn }, event => {
            if ('text' in event) text += event.text;
        });
        return text.trim()
            ? { ok: true }
            : { ok: false, message: 'The AI answered, but its reply had no text.' };
    } catch (err) {
        /* Recovered: the failure is returned as a failed test with its message, which the settings show. */
        return {
            ok: false,
            message: messageOf(err),
            ...(err instanceof AiBusyError ? { busy: err.busy } : {}),
        };
    }
}

/* Gemini's list names models `models/gemini-…`; chat takes the bare name
 * (aistudio.google.com/docs/openai: `model="gemini-…"`) */
const chatModelId = (s: AiEndpoint, id: string) =>
    s.kind === 'gemini' ? id.replace(/^models\//, '') : id;

/** The models, and their prices where the list gives them (OpenRouter, SETTINGS-37). `refused`
 * when the provider turned the key itself away, not only the list. */
export type ModelList =
    | { kind: 'listed'; ids: string[]; prices?: Record<string, ModelPrice> }
    | { kind: 'unlisted'; reason: string; refused?: true };

/* what a key the provider doesn't take answers: 401, and Google's 400 ("API key not valid"). Not
 * 403: a key allowed to chat but not to list models is a working key (OpenAI's restricted keys) */
const REFUSED_STATUS: ReadonlySet<number> = new Set([400, 401]);
const refusal = (status: number) => (REFUSED_STATUS.has(status) ? { refused: true as const } : {});

/** A request that costs nothing, its whole answer read inside the time it may take. */
async function askFree(e: AiEndpoint, req: FreeProviderRequest, fetchFn: FetchFn) {
    const limit = patience(
        FREE_REQUEST_MS,
        () => new Error(`${providerName(e.kind)} didn't answer.`),
    );
    try {
        const resp = await limit.wait(send(fetchFn, req, limit.signal));
        return { ok: resp.ok, status: resp.status, body: await limit.wait(resp.text()) };
    } finally {
        limit.enough();
    }
}

/**
 * SETTINGS-834: whether the provider takes the key, with its models, asked without spending
 * anything: the model list answers for the key too. OpenRouter lists its models to anyone, so
 * there the key's own usage page answers for it.
 */
export async function checkKey(e: AiEndpoint, fetchFn: FetchFn): Promise<ModelList> {
    if (AI_KIND_INFO[e.kind].usage !== 'openrouter-key') return listModels(e, fetchFn);
    const [list, key] = await Promise.all([listModels(e, fetchFn), fetchProviderUsage(e, fetchFn)]);
    return key.kind === 'unavailable' && key.refused
        ? { kind: 'unlisted', reason: key.reason, refused: true }
        : list;
}

/** SETTINGS-15: the provider's models, or why there's no list (typing a name still works). */
export async function listModels(s: AiEndpoint, fetchFn: FetchFn = fetch): Promise<ModelList> {
    const list = await listUnscrubbed(s, fetchFn);
    return list.kind === 'listed' ? list : { ...list, reason: hideKey(s, list.reason) };
}

async function listUnscrubbed(s: AiEndpoint, fetchFn: FetchFn): Promise<ModelList> {
    try {
        const { ok, status, body } = await askFree(s, modelsRequest(s), fetchFn);
        if (!ok) {
            const reason = providerErrorText(status, body);
            return { kind: 'unlisted', reason, ...refusal(status) };
        }
        const json: unknown = JSON.parse(body);
        const ids = parseModelList(json);
        if (!ids) return { kind: 'unlisted', reason: "the answer wasn't a model list" };
        const sorted = ids.map(id => chatModelId(s, id)).sort();
        return AI_KIND_INFO[s.kind].prices === 'model-list'
            ? { kind: 'listed', ids: sorted, prices: parseModelPrices(json) }
            : { kind: 'listed', ids: sorted };
    } catch (err) {
        /* Recovered: a failed model listing is returned as unlisted with the reason, and the settings show the reason. */
        return { kind: 'unlisted', reason: messageOf(err) };
    }
}

/*
 * Usage as the provider counts it. OpenRouter: GET /api/v1/key, in credits
 * (openrouter.ai/docs/api/reference/limits). LiteLLM: GET /key/info, spend in US dollars
 * (docs.litellm.ai/docs/proxy/virtual_keys); a key asking about itself isn't documented and
 * some versions refuse it, which shows as "unavailable" with the server's words.
 */
const OpenRouterKeySchema = z.object({
    data: z.object({
        usage: z.number(),
        usage_daily: z.number().optional(),
        usage_monthly: z.number().optional(),
        limit: z.number().nullable().optional(),
        limit_remaining: z.number().nullable().optional(),
    }),
});
const LiteLlmKeySchema = z.object({
    info: z.object({ spend: z.number(), max_budget: z.number().nullable().optional() }),
});

/** The provider's figure against its own limit, for a bar (SETTINGS-32). */
export interface ProviderMeter {
    /** what the bar measures, for a screen reader */
    label: string;
    used: number;
    limit: number;
    /** the amounts in words, beside the bar */
    text: string;
}

/* Each figure is said once (SETTINGS-32): a line, a bar, or both where the line says what the
 * bar doesn't; never neither. */
export type ProviderUsage =
    | { kind: 'reported'; text: string; meter: null }
    | { kind: 'reported'; text: string | null; meter: ProviderMeter }
    | { kind: 'unavailable'; reason: string; refused?: true }
    | { kind: 'device' };

const credits = (n: number) => n.toFixed(2);

export function openRouterUsageText(json: unknown): string | null {
    const r = OpenRouterKeySchema.safeParse(json);
    if (!r.success) return null;
    const d = r.data.data;
    const periods =
        d.usage_daily !== undefined && d.usage_monthly !== undefined
            ? `${credits(d.usage_daily)} credits today, ${credits(d.usage_monthly)} this month`
            : `${credits(d.usage)} credits used`;
    /* with what remains given, the limit is the bar's to say (openRouterMeter) */
    const limit =
        d.limit === null || d.limit === undefined
            ? ' · no limit on this key'
            : d.limit_remaining === null || d.limit_remaining === undefined
              ? ` · limit ${credits(d.limit)}`
              : '';
    return `OpenRouter: ${periods}${limit}`;
}

export function liteLlmUsageText(json: unknown): string | null {
    const r = LiteLlmKeySchema.safeParse(json);
    if (!r.success) return null;
    const { spend, max_budget } = r.data.info;
    const budget =
        max_budget !== null && max_budget !== undefined
            ? ` of a $${max_budget.toFixed(2)} budget`
            : ' (no budget on this key)';
    return `LiteLLM: $${spend.toFixed(2)} spent${budget}`;
}

/*
 * OpenRouter's limit resets on the key's `limit_reset` schedule while `usage` counts all time
 * (openrouter.ai/docs/api/reference/limits), so the use of the limit is the limit less what it
 * says remains; with no remainder given there is no bar rather than a wrong one.
 */
export function openRouterMeter(json: unknown): ProviderMeter | null {
    const r = OpenRouterKeySchema.safeParse(json);
    if (!r.success) return null;
    const { limit, limit_remaining: remaining } = r.data.data;
    if (limit === null || limit === undefined || remaining === null || remaining === undefined)
        return null;
    const used = Math.max(0, limit - remaining);
    return {
        label: "OpenRouter key's credit limit",
        used,
        limit,
        text: `Credit limit: ${credits(used)} of ${credits(limit)} used`,
    };
}

export function liteLlmMeter(json: unknown): ProviderMeter | null {
    const r = LiteLlmKeySchema.safeParse(json);
    if (!r.success) return null;
    const { spend, max_budget: budget } = r.data.info;
    if (budget === null || budget === undefined) return null;
    return {
        label: "LiteLLM key's budget",
        used: spend,
        limit: budget,
        text: `LiteLLM: $${spend.toFixed(2)} of a $${budget.toFixed(2)} budget spent`,
    };
}

function openRouterUsage(json: unknown): ProviderUsage | null {
    const text = openRouterUsageText(json);
    if (text === null) return null;
    const meter = openRouterMeter(json);
    return meter ? { kind: 'reported', text, meter } : { kind: 'reported', text, meter: null };
}

/* LiteLLM's line says only the spend and budget, so with a budget the bar says it all */
function liteLlmUsage(json: unknown): ProviderUsage | null {
    const text = liteLlmUsageText(json);
    if (text === null) return null;
    const meter = liteLlmMeter(json);
    return meter
        ? { kind: 'reported', text: null, meter }
        : { kind: 'reported', text, meter: null };
}

/* LiteLLM's management routes sit at the server's root, beside its OpenAI `/v1` routes */
const liteLlmRoot = (baseUrl: string) => baseUrl.trim().replace(/\/+$/, '').replace(/\/v1$/, '');

/** The provider's own usage figures, where it reports them (SETTINGS-11). */
export async function fetchProviderUsage(
    s: AiEndpoint,
    fetchFn: FetchFn = fetch,
): Promise<ProviderUsage> {
    const usage = await usageUnscrubbed(s, fetchFn);
    return usage.kind === 'unavailable' ? { ...usage, reason: hideKey(s, usage.reason) } : usage;
}

async function usageUnscrubbed(s: AiEndpoint, fetchFn: FetchFn): Promise<ProviderUsage> {
    const source = AI_KIND_INFO[s.kind].usage;
    if (source === 'device') return { kind: 'device' };
    const url =
        source === 'openrouter-key'
            ? `${s.baseUrl.trim().replace(/\/+$/, '')}/key`
            : `${liteLlmRoot(s.baseUrl)}/key/info`;
    try {
        const headers = keyedHeaders(s, { method: 'GET', url });
        const { ok, status, body } = await askFree(s, { method: 'GET', url, headers }, fetchFn);
        if (!ok) {
            const reason = providerErrorText(status, body);
            return { kind: 'unavailable', reason, ...refusal(status) };
        }
        const json: unknown = JSON.parse(body);
        const reported = source === 'openrouter-key' ? openRouterUsage(json) : liteLlmUsage(json);
        return (
            reported ?? {
                kind: 'unavailable',
                reason: "the answer wasn't in the shape its docs give",
            }
        );
    } catch (err) {
        /* Recovered: a failed price lookup is returned as unavailable with the reason, which the settings show. */
        return { kind: 'unavailable', reason: messageOf(err) };
    }
}
