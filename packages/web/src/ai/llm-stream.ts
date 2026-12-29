import { guard } from '@gameslate/sdk';
import { z } from 'zod';
import {
    AI_KIND_INFO,
    hideKey,
    keyedHeaders,
    modelFor,
    otherAiKeyProblem,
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
    TEST_WORDS,
    testRequest,
    type FreeProviderRequest,
    type ProviderRequest,
    type StreamEvent,
    type TokenUsage,
} from './ai-protocols.js';
import type { ModelPrice } from './ai-prices.js';
import {
    AiBusyError,
    FIRST_WORDS_CAP_MS,
    firstWordsMs,
    FREE_REQUEST_MS,
    isBusyStatus,
    patience,
    providerName,
    type BusyModel,
    type Patience,
} from './ai-busy.js';
import { replyCount, type OnReplyUsage } from './reply-count.js';
import { sanitizeChatHistoryForLlm, type ChatTurn } from './llm.js';

/*
 * Calls from this device straight to its chosen AI (CHAT-03): the streamed chat reply, the Test
 * button, the model list and the provider's own usage figures. Nothing goes through the PC.
 * Every message a failure shows has the key taken out first (SETTINGS-28).
 */

export type FetchFn = typeof fetch;

const BAD_LINE_SHOWN = 80;

/** The SSE `data:` payload of one line of a stream: none for comments, blanks and [DONE]; a
 * data line that isn't JSON throws (lines arrive whole, so it isn't a partial one), the key taken
 * out before the cut (SETTINGS-28). */
export function ssePayload(e: AiEndpoint, rawLine: string): unknown {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return undefined;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return undefined;
    try {
        return JSON.parse(payload);
    } catch {
        const shown = hideKey(e, payload).slice(0, BAD_LINE_SHOWN);
        throw new Error(`The AI sent a line that isn't JSON: ${shown}`);
    }
}

/** Splits a byte stream into lines (the last one may lack a newline) and hands each payload on;
 * anything that arrives, a keep-alive comment too, starts the wait in silence again. */
async function consumeSse(
    e: AiEndpoint,
    resp: Response,
    limit: Patience,
    onPayload: (payload: unknown) => void,
): Promise<void> {
    if (!resp.body) return;
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    const processLine = (line: string): void => {
        const payload = ssePayload(e, line);
        if (payload !== undefined) onPayload(payload);
    };
    try {
        for (;;) {
            const { value, done } = await limit.wait(reader.read());
            limit.heard();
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
    /** whether the provider may charge for the question (SETTINGS-11): yes from when it is sent, no
     * again once it is refused */
    onMayCharge?: (may: boolean) => void;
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
    const model = modelFor(settings, Boolean(params.fast));
    const { onMayCharge, fetchFn = fetch } = params;
    await streamEvents({ settings, req, model, fetchFn, signal, onMayCharge }, event => {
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
    /** the model asked, for the card when it can't answer (SETTINGS-839, 840) */
    model: string;
    fetchFn: FetchFn;
    signal?: AbortSignal | undefined;
    onMayCharge?: ((may: boolean) => void) | undefined;
}

/** Sends a request that streams and hands on its text and usage; a refusal, an error in the
 * stream, or no first words in time throws. */
async function streamEvents(
    { settings, req, model, fetchFn, signal, onMayCharge }: StreamCall,
    onEvent: (event: { text: string } | { usage: Partial<TokenUsage> }) => void,
): Promise<void> {
    const cannotAnswer = (why: BusyModel['why']) =>
        new AiBusyError({ kind: settings.kind, model, why });
    const limit = patience(
        { silenceMs: firstWordsMs(settings.kind), capMs: FIRST_WORDS_CAP_MS },
        heardAny => cannotAnswer(heardAny ? 'wordless' : 'silent'),
        signal,
    );
    let begun = false;
    const handle = (event: StreamEvent) => {
        if (!event) return;
        if ('error' in event) {
            /* an overload in place of an answer is a refusal; after a beginning it may be charged */
            if (event.busy && !begun) onMayCharge?.(false);
            throw event.busy ? cannotAnswer('turned-away') : new Error(event.error);
        }
        if ('text' in event) limit.enough();
        onEvent(event);
    };
    try {
        /* offline, it never leaves the device; an answer all the same (a server on this machine)
         * says it did */
        onMayCharge?.(navigator.onLine !== false);
        const resp = await limit.wait(send(fetchFn, req, limit.signal));
        onMayCharge?.(resp.ok);
        if (isBusyStatus(resp.status)) throw cannotAnswer('turned-away');
        const failure = resp.ok
            ? ''
            : providerErrorText(settings, resp.status, await limit.wait(resp.text()));
        guard(resp.ok, () => failure);
        await consumeSse(settings, resp, limit, payload => {
            parseEvent(settings, payload).forEach(handle);
            begun = true;
        });
    } finally {
        limit.enough();
    }
}

/** `busy` when the model can't answer now: the settings are fine (SETTINGS-840). */
export type TestResult = { ok: true } | { ok: false; message: string; busy?: BusyModel };

/** What the test question needs to be sent, and to be counted like any reply (SETTINGS-11). */
export interface TestSpend extends SpendCheck {
    count: OnReplyUsage;
}

/** SETTINGS-16: one short request; "Connected", or the provider's own words. */
export async function testConnection(
    s: LlmSettings,
    spend: TestSpend,
    fetchFn: FetchFn = fetch,
): Promise<TestResult> {
    const result = await testUnscrubbed(s, spend, fetchFn);
    return result.ok ? result : { ...result, message: hideKey(s, result.message) };
}

async function testUnscrubbed(
    s: LlmSettings,
    spend: TestSpend,
    fetchFn: FetchFn,
): Promise<TestResult> {
    const counted = replyCount(s, TEST_WORDS, spend.count);
    try {
        const { onMayCharge } = counted;
        const call = {
            settings: s,
            req: testRequest(s, spend),
            model: modelFor(s, false),
            fetchFn,
            onMayCharge,
        };
        await streamEvents(call, event => {
            if ('text' in event) counted.onText(event.text);
            else counted.onUsage(event.usage);
        });
        counted.end(true);
        return counted.text().trim()
            ? { ok: true }
            : { ok: false, message: 'The AI answered, but its reply had no text.' };
    } catch (err) {
        /* Recovered: the failure is returned as a failed test with its message, which the settings show. */
        counted.end(false);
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
 * when the provider turned the key itself away, not only the list. `keyUnchecked`: why a list that
 * answers anyone says nothing of the key. */
export type ModelList =
    | {
          kind: 'listed';
          ids: string[];
          prices?: Record<string, ModelPrice>;
          keyUnchecked?: string;
      }
    | { kind: 'unlisted'; reason: string; refused?: true };

/* Whether the answer says the key itself is wrong: a 401; from a provider at its own address a 400
 * too, though Google's (its answer to a wrong key, "API key not valid") only when its words are
 * about the key. A server of the player's own may answer 400 to anything. Not 403: a key allowed to
 * chat but not to list models is a working key (OpenAI's restricted keys). */
const GOOGLE_KEY_WORDS = /api[ _]?key/i;
function refusal(e: AiEndpoint, status: number, body: string): { refused?: true } {
    const refused =
        status === 401 ||
        (status === 400 &&
            !AI_KIND_INFO[e.kind].editableAddress &&
            (e.kind !== 'gemini' || GOOGLE_KEY_WORDS.test(body)));
    return refused ? { refused } : {};
}

/** A request that costs nothing, its whole answer read inside the time it may take. */
async function askFree(e: AiEndpoint, req: FreeProviderRequest, fetchFn: FetchFn) {
    const limit = patience(
        { silenceMs: FREE_REQUEST_MS },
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
 * SETTINGS-842: whether the provider takes the key, with its models, asked without spending
 * anything: the model list answers for the key too. OpenRouter lists its models to anyone, so
 * there the key's own usage page answers for it. Another AI's key is refused with nothing asked.
 */
export async function checkKey(e: AiEndpoint, fetchFn: FetchFn): Promise<ModelList> {
    const otherAi = otherAiKeyProblem(e);
    if (otherAi !== null) return { kind: 'unlisted', reason: otherAi, refused: true };
    if (AI_KIND_INFO[e.kind].usage !== 'openrouter-key') return listModels(e, fetchFn);
    const [list, key] = await Promise.all([listModels(e, fetchFn), fetchProviderUsage(e, fetchFn)]);
    if (key.kind !== 'unavailable') return list;
    if (key.refused) return { kind: 'unlisted', reason: key.reason, refused: true };
    return list.kind === 'listed' ? { ...list, keyUnchecked: key.reason } : list;
}

/** Why the check said neither that the key works nor that it is wrong; null when it said one. */
export function uncheckedReason(models: ModelList | null): string | null {
    if (models === null) return null;
    if (models.kind === 'listed') return models.keyUnchecked ?? null;
    return models.refused ? null : models.reason;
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
            const reason = providerErrorText(s, status, body);
            return { kind: 'unlisted', reason, ...refusal(s, status, body) };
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
            const reason = providerErrorText(s, status, body);
            return { kind: 'unavailable', reason, ...refusal(s, status, body) };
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
