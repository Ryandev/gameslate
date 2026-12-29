import { z } from 'zod';
import { isBusyStatus } from './ai-busy.js';
import type { ModelPrice } from './ai-prices.js';
import {
    AI_KIND_INFO,
    hideKey,
    keyedHeaders,
    modelFor,
    spendingHeaders,
    type AiEndpoint,
    type SpendCheck,
    type LlmSettings,
} from './ai-settings.js';

/*
 * The two wire formats chat speaks, straight from the browser to the provider: Anthropic's
 * Messages API and OpenAI's Chat Completions (OpenAI, OpenRouter, LiteLLM, Ollama, LM Studio and
 * any other server that copies it). A thin layer of our own rather than the providers' SDKs: we
 * need one streaming call, one model list and one error shape each, and the SDKs would add two
 * dependencies to the phone's bundle for that. Every response is untrusted JSON, checked here.
 */

export type Turn = { role: 'user' | 'assistant'; content: string };

/** Tokens one reply used, as the provider reported them in the stream. */
export interface TokenUsage {
    inputTokens: number;
    outputTokens: number;
    /** what the reply was charged, in credits, where the provider says (OpenRouter, SETTINGS-33) */
    costCredits?: number;
}

/** One streamed event: a text delta, the reply's usage, an error, or nothing to act on. */
export type StreamEvent =
    | { text: string }
    | { usage: Partial<TokenUsage> }
    /** `busy`: the provider said it is overloaded, not that anything is wrong (SETTINGS-839) */
    | { error: string; busy?: true }
    | null;

export interface ProviderRequest {
    url: string;
    headers: Record<string, string>;
    body: unknown;
}

/** A request that costs nothing: a GET with the key, and no body (SETTINGS-36). */
export interface FreeProviderRequest {
    method: 'GET';
    url: string;
    headers: Record<string, string>;
}

const ANTHROPIC_MAX_TOKENS = 2048;
const ANTHROPIC_FAST_MAX_TOKENS = 1200;

/* These think before they answer unless told not to, and thinking counts toward `max_tokens`, so a
 * short reply could end before its first word. Each takes its own word for it; the 5.6 models
 * refuse both (platform.claude.com/docs/en/build-with-claude/effort, read 2026-12-29). */
function withoutThinkingFirst(model: string) {
    if (/^claude-(sonnet|opus)-5-5\b/.test(model)) return { thinking: { type: 'between_tools' } };
    if (/^claude-haiku-5-5\b/.test(model)) return { thinking: { type: 'disabled' } };
    return {};
}

const trimSlash = (url: string) => url.trim().replace(/\/+$/, '');

/** A streamed chat request in the settings' protocol; throws with no usage limit chosen for a
 * type that charges (SETTINGS-36). */
export function chatRequest(
    s: LlmSettings,
    {
        systemPrompt,
        turns,
        fast,
        spend,
    }: { systemPrompt: string; turns: Turn[]; fast: boolean; spend: SpendCheck },
): ProviderRequest {
    const model = modelFor(s, fast);
    const base = trimSlash(s.baseUrl);
    if (AI_KIND_INFO[s.kind].protocol === 'anthropic') {
        const url = `${base}/v1/messages`;
        return {
            url,
            headers: spendingHeaders(s, url, spend),
            body: {
                model,
                max_tokens: fast ? ANTHROPIC_FAST_MAX_TOKENS : ANTHROPIC_MAX_TOKENS,
                ...withoutThinkingFirst(model),
                stream: true,
                /* the prompt's long fixed part is cached between questions */
                system: [
                    { type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } },
                ],
                messages: turns,
            },
        };
    }
    const url = `${base}/chat/completions`;
    return {
        url,
        headers: spendingHeaders(s, url, spend),
        /* no token cap: OpenAI's newer models refuse `max_tokens` and other servers don't all
         * take `max_completion_tokens`; the prompt asks for short replies */
        body: {
            model,
            stream: true,
            stream_options: { include_usage: true },
            messages: [{ role: 'system', content: systemPrompt }, ...turns],
        },
    };
}

/** Test's request (SETTINGS-16): a chat request like any other, streamed with the
 * same options, so Test can't pass where chat would fail. */
const TEST_SYSTEM = 'Reply with the word OK.';
const TEST_QUESTION = 'OK?';
/** All the test question sends. */
export const TEST_WORDS: readonly string[] = [TEST_SYSTEM, TEST_QUESTION];

export function testRequest(s: LlmSettings, spend: SpendCheck): ProviderRequest {
    return chatRequest(s, {
        systemPrompt: TEST_SYSTEM,
        turns: [{ role: 'user', content: TEST_QUESTION }],
        fast: false,
        spend,
    });
}

/** The provider's model list (SETTINGS-15). */
export function modelsRequest(s: AiEndpoint): FreeProviderRequest {
    const base = trimSlash(s.baseUrl);
    const url =
        AI_KIND_INFO[s.kind].protocol === 'anthropic'
            ? `${base}/v1/models?limit=100`
            : `${base}/models`;
    return { method: 'GET', url, headers: keyedHeaders(s, { method: 'GET', url }) };
}

/* Both protocols answer a model list as `{ data: [{ id }] }` (Anthropic's /v1/models, OpenAI's
 * /models and the servers that copy it). */
const ModelListSchema = z.object({ data: z.array(z.object({ id: z.string().min(1) })) });

/** The model ids in a list response, or null when it isn't one. */
export function parseModelList(json: unknown): string[] | null {
    const r = ModelListSchema.safeParse(json);
    return r.success ? r.data.data.map(m => m.id) : null;
}

/*
 * OpenRouter's list gives each model's price as a string of US dollars per token, `prompt` for
 * input and `completion` for output (the PublicPricing schema of GET /api/v1/models,
 * openrouter.ai/docs/api/api-reference/models/get-models, read 2026-12-12). Read model by model,
 * so one odd entry costs only its own price. A price that isn't a number of zero or more (a
 * router whose price depends on the model it picks) gives none.
 */
const PricedModelSchema = z.object({
    id: z.string().min(1),
    pricing: z.object({ prompt: z.string(), completion: z.string() }),
});
const PER_MILLION = 1_000_000;

const perMillion = (perToken: string): number | null => {
    const n = Number(perToken);
    return perToken.trim() !== '' && Number.isFinite(n) && n >= 0 ? n * PER_MILLION : null;
};

/** The prices in OpenRouter's model list, per million tokens, by model id (SETTINGS-37). */
export function parseModelPrices(json: unknown): Record<string, ModelPrice> {
    const list = z.object({ data: z.array(z.unknown()) }).safeParse(json);
    const prices: Record<string, ModelPrice> = {};
    for (const entry of list.success ? list.data.data : []) {
        const m = PricedModelSchema.safeParse(entry);
        if (!m.success) continue;
        const input = perMillion(m.data.pricing.prompt);
        const output = perMillion(m.data.pricing.completion);
        if (input !== null && output !== null) {
            prices[m.data.id] = { inputPerMTok: input, outputPerMTok: output };
        }
    }
    return prices;
}

const ErrorWordsSchema = z.union([
    z.object({ error: z.object({ message: z.string().min(1) }) }),
    z.object({ error: z.string().min(1) }),
    z.object({ message: z.string().min(1) }),
]);
const ERROR_TEXT_MAX = 300;

/** The provider's own words for a failed call (SETTINGS-16): its error message, else its text. The
 * key is taken out before the cut: half a key left at the end no longer looks like one
 * (SETTINGS-28). */
export function providerErrorText(e: AiEndpoint, status: number, bodyText: string): string {
    const shown = (words: string) => hideKey(e, words).slice(0, ERROR_TEXT_MAX);
    let json: unknown;
    try {
        json = JSON.parse(bodyText);
    } catch {
        /* Recovered: a proxy page or plain text: shown as it is */
        json = undefined;
    }
    const r = ErrorWordsSchema.safeParse(json);
    if (r.success) {
        const d = r.data;
        const words =
            'message' in d ? d.message : typeof d.error === 'string' ? d.error : d.error.message;
        return shown(words);
    }
    return shown(bodyText.trim()) || `The AI answered ${status} with no message.`;
}

/* usage is read apart from the event it rides on: a count in an odd shape costs the count,
 * never the event (and the text beside it) */
const AnthropicUsageSchema = z.object({
    input_tokens: z.number().optional(),
    cache_creation_input_tokens: z.number().nullable().optional(),
    cache_read_input_tokens: z.number().nullable().optional(),
    output_tokens: z.number().optional(),
});
const AnthropicEventSchema = z.union([
    z.object({ type: z.literal('error'), error: z.unknown().optional() }),
    z.object({
        type: z.literal('content_block_delta'),
        delta: z.object({ text: z.string().optional() }),
    }),
    z.object({
        type: z.literal('message_start'),
        message: z.object({ usage: z.unknown().optional() }),
    }),
    z.object({ type: z.literal('message_delta'), usage: z.unknown().optional() }),
]);
const MessageSchema = z.object({ message: z.string() });
/* an overload told inside a stream that began well: Anthropic's by its type
 * (platform.claude.com/docs/en/build-with-claude/streaming, "Error events"), the others' by the
 * status they would have answered with */
const OverloadSchema = z.union([
    z.object({ type: z.literal('overloaded_error') }),
    z.object({ code: z.number().refine(isBusyStatus) }),
    /* OpenAI's overload, by the code and the type its docs give the 503
     * (developers.openai.com/api/docs/guides/error-codes); they don't show one inside a stream */
    z.object({ code: z.literal('server_is_overloaded') }),
    z.object({ type: z.literal('service_unavailable_error') }),
]);
const streamError = (raw: unknown, otherwise: string): { error: string; busy?: true } => {
    const detail = MessageSchema.safeParse(raw);
    return {
        error: detail.success ? detail.data.message : otherwise,
        ...(OverloadSchema.safeParse(raw).success ? { busy: true as const } : {}),
    };
};

/* input counts every input token, cached or not; output is the running total so far */
function anthropicUsage(raw: unknown): StreamEvent {
    const r = AnthropicUsageSchema.safeParse(raw);
    if (!r.success) return null;
    const u = r.data;
    const input =
        (u.input_tokens ?? 0) +
        (u.cache_creation_input_tokens ?? 0) +
        (u.cache_read_input_tokens ?? 0);
    const usage = {
        ...(input > 0 ? { inputTokens: input } : {}),
        ...(u.output_tokens !== undefined ? { outputTokens: u.output_tokens } : {}),
    };
    return Object.keys(usage).length > 0 ? { usage } : null;
}

export function parseAnthropicEvent(payload: unknown): StreamEvent {
    const r = AnthropicEventSchema.safeParse(payload);
    if (!r.success) return null;
    switch (r.data.type) {
        case 'error':
            return streamError(r.data.error, 'Claude stream error');
        case 'content_block_delta':
            return r.data.delta.text ? { text: r.data.delta.text } : null;
        case 'message_start':
            return anthropicUsage(r.data.message.usage);
        case 'message_delta':
            return anthropicUsage(r.data.usage);
    }
}

const OpenAiEventSchema = z.object({
    choices: z
        .array(z.object({ delta: z.object({ content: z.unknown() }).partial().optional() }))
        .optional(),
    usage: z.unknown().optional(),
    error: z.unknown().optional(),
});
const OpenAiUsageSchema = z.object({
    prompt_tokens: z.number().optional(),
    completion_tokens: z.number().optional(),
});
/*
 * OpenRouter adds the reply's charge to its usage, in credits, on every reply (no request flag:
 * `usage: { include: true }` is deprecated and has no effect), openrouter.ai/docs/use-cases/
 * usage-accounting. Read on its own, so an odd cost costs only the cost.
 */
const CostSchema = z.object({ cost: z.number().nonnegative() });

/* the usage a chunk reported, as much of it as is there; null when none. The cost is read only
 * from a provider that documents one (`reportsCost`), so it is never another server's field. */
function openAiUsage(raw: unknown, reportsCost: boolean): Partial<TokenUsage> | null {
    const r = OpenAiUsageSchema.safeParse(raw);
    if (!r.success) return null;
    const cost = reportsCost ? CostSchema.safeParse(raw) : null;
    const usage = {
        ...(r.data.prompt_tokens !== undefined ? { inputTokens: r.data.prompt_tokens } : {}),
        ...(r.data.completion_tokens !== undefined
            ? { outputTokens: r.data.completion_tokens }
            : {}),
        ...(cost?.success ? { costCredits: cost.data.cost } : {}),
    };
    return Object.keys(usage).length > 0 ? usage : null;
}

/* A chunk may carry text and the usage together (OpenRouter's last chunk keeps a choice). */
export function parseOpenAiEvent(payload: unknown, reportsCost = false): StreamEvent[] {
    const r = OpenAiEventSchema.safeParse(payload);
    if (!r.success) return [];
    /* servers that copy the format send `error: null` on good chunks */
    if (r.data.error !== undefined && r.data.error !== null) {
        return [streamError(r.data.error, 'AI stream error')];
    }
    const out: StreamEvent[] = [];
    const content = r.data.choices?.[0]?.delta?.content;
    if (typeof content === 'string' && content) out.push({ text: content });
    const usage = openAiUsage(r.data.usage, reportsCost);
    if (usage) out.push({ usage });
    return out;
}

/** The events in one stream payload, in the settings' protocol. */
export function parseEvent(s: LlmSettings, payload: unknown): StreamEvent[] {
    if (AI_KIND_INFO[s.kind].protocol === 'anthropic') {
        const e = parseAnthropicEvent(payload);
        return e ? [e] : [];
    }
    return parseOpenAiEvent(payload, AI_KIND_INFO[s.kind].replyCost === true);
}
