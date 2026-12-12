import { z } from 'zod';
import { AI_KIND_INFO, modelFor, type LlmSettings } from './ai-settings.js';

/*
 * The two wire formats chat speaks, straight from the browser to the provider: Anthropic's
 * Messages API and OpenAI's Chat Completions (OpenAI, OpenRouter, LiteLLM, Ollama, LM Studio and
 * any other server that copies it). A thin layer of our own rather than the providers' SDKs: we
 * need one streaming call, one model list and one error shape each, and the SDKs would add two
 * dependencies to the phone's bundle for that. Every response is untrusted JSON, checked here.
 */

/** What a call needs to know of the settings to reach the provider. */
export type AiEndpoint = Pick<LlmSettings, 'kind' | 'apiKey' | 'baseUrl'>;

export type Turn = { role: 'user' | 'assistant'; content: string };

/** Tokens one reply used, as the provider reported them in the stream. */
export interface TokenUsage {
    inputTokens: number;
    outputTokens: number;
}

/** One streamed event: a text delta, the reply's usage, an error, or nothing to act on. */
export type StreamEvent =
    { text: string } | { usage: Partial<TokenUsage> } | { error: string } | null;

export interface ProviderRequest {
    url: string;
    headers: Record<string, string>;
    body: unknown;
}

/* The current API version, and the key as a Bearer token: https://platform.claude.com/docs/en/api/overview
 * (Bearer takes "an access token or a Developer API key"; x-api-key is the legacy fallback). */
export const ANTHROPIC_VERSION = '2026-10-21';
const ANTHROPIC_MAX_TOKENS = 2048;
const ANTHROPIC_FAST_MAX_TOKENS = 1200;

const trimSlash = (url: string) => url.trim().replace(/\/+$/, '');

/** The headers every Anthropic call carries. The browser opt-in header is what lets a page call
 * the API at all (platform.claude.com/docs/en/manage-claude/authentication#browser-based-applications). */
export function anthropicHeaders(key: string): Record<string, string> {
    return {
        'content-type': 'application/json',
        authorization: `Bearer ${key.trim()}`,
        'anthropic-version': ANTHROPIC_VERSION,
        'anthropic-dangerous-direct-browser-access': 'true',
    };
}

/** The headers of an OpenAI-style call: a key only when there is one (Ollama takes none). */
export function openAiHeaders(key: string): Record<string, string> {
    const k = key.trim();
    return {
        'content-type': 'application/json',
        ...(k ? { authorization: `Bearer ${k}` } : {}),
    };
}

/** A streamed chat request in the settings' protocol. */
export function chatRequest(
    s: LlmSettings,
    { systemPrompt, turns, fast }: { systemPrompt: string; turns: Turn[]; fast: boolean },
): ProviderRequest {
    const model = modelFor(s, fast);
    const base = trimSlash(s.baseUrl);
    if (AI_KIND_INFO[s.kind].protocol === 'anthropic') {
        const supportsBetweenTools = /^claude-(sonnet|opus)-5-5\b/.test(model);
        return {
            url: `${base}/v1/messages`,
            headers: anthropicHeaders(s.apiKey),
            body: {
                model,
                max_tokens: fast ? ANTHROPIC_FAST_MAX_TOKENS : ANTHROPIC_MAX_TOKENS,
                ...(supportsBetweenTools ? { thinking: { type: 'between_tools' } } : {}),
                stream: true,
                /* the prompt's long fixed part is cached between questions */
                system: [
                    { type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } },
                ],
                messages: turns,
            },
        };
    }
    return {
        url: `${base}/chat/completions`,
        headers: openAiHeaders(s.apiKey),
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

/** The Test button's request (SETTINGS-16): a chat request like any other, streamed with the
 * same options, so Test can't pass where chat would fail. */
export function testRequest(s: LlmSettings): ProviderRequest {
    return chatRequest(s, {
        systemPrompt: 'Reply with the word OK.',
        turns: [{ role: 'user', content: 'OK?' }],
        fast: false,
    });
}

/** The provider's model list (SETTINGS-15). */
export function modelsRequest(s: AiEndpoint): Omit<ProviderRequest, 'body'> {
    const base = trimSlash(s.baseUrl);
    if (AI_KIND_INFO[s.kind].protocol === 'anthropic') {
        return { url: `${base}/v1/models?limit=100`, headers: anthropicHeaders(s.apiKey) };
    }
    return { url: `${base}/models`, headers: openAiHeaders(s.apiKey) };
}

/* Both protocols answer a model list as `{ data: [{ id }] }` (Anthropic's /v1/models, OpenAI's
 * /models and the servers that copy it). */
const ModelListSchema = z.object({ data: z.array(z.object({ id: z.string().min(1) })) });

/** The model ids in a list response, or null when it isn't one. */
export function parseModelList(json: unknown): string[] | null {
    const r = ModelListSchema.safeParse(json);
    return r.success ? r.data.data.map(m => m.id) : null;
}

const ErrorWordsSchema = z.union([
    z.object({ error: z.object({ message: z.string().min(1) }) }),
    z.object({ error: z.string().min(1) }),
    z.object({ message: z.string().min(1) }),
]);
const ERROR_TEXT_MAX = 300;

/** The provider's own words for a failed call (SETTINGS-16): its error message, else its text. */
export function providerErrorText(status: number, bodyText: string): string {
    let json: unknown;
    try {
        json = JSON.parse(bodyText);
    } catch {
        /* a proxy page or plain text: shown as it is */
        json = undefined;
    }
    const r = ErrorWordsSchema.safeParse(json);
    if (r.success) {
        const d = r.data;
        const words =
            'message' in d ? d.message : typeof d.error === 'string' ? d.error : d.error.message;
        return words.slice(0, ERROR_TEXT_MAX);
    }
    const text = bodyText.trim().slice(0, ERROR_TEXT_MAX);
    return text || `The AI answered ${status} with no message.`;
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
        case 'error': {
            const detail = MessageSchema.safeParse(r.data.error);
            return { error: detail.success ? detail.data.message : 'Claude stream error' };
        }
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

/* the usage a chunk reported, as much of it as is there; null when none */
function openAiUsage(raw: unknown): Partial<TokenUsage> | null {
    const r = OpenAiUsageSchema.safeParse(raw);
    if (!r.success) return null;
    const usage = {
        ...(r.data.prompt_tokens !== undefined ? { inputTokens: r.data.prompt_tokens } : {}),
        ...(r.data.completion_tokens !== undefined
            ? { outputTokens: r.data.completion_tokens }
            : {}),
    };
    return Object.keys(usage).length > 0 ? usage : null;
}

/* A chunk may carry text and the usage together (OpenRouter's last chunk keeps a choice). */
export function parseOpenAiEvent(payload: unknown): StreamEvent[] {
    const r = OpenAiEventSchema.safeParse(payload);
    if (!r.success) return [];
    /* servers that copy the format send `error: null` on good chunks */
    if (r.data.error !== undefined && r.data.error !== null) {
        const detail = MessageSchema.safeParse(r.data.error);
        return [{ error: detail.success ? detail.data.message : 'AI stream error' }];
    }
    const out: StreamEvent[] = [];
    const content = r.data.choices?.[0]?.delta?.content;
    if (typeof content === 'string' && content) out.push({ text: content });
    const usage = openAiUsage(r.data.usage);
    if (usage) out.push({ usage });
    return out;
}

/** The events in one stream payload, in the settings' protocol. */
export function parseEvent(s: LlmSettings, payload: unknown): StreamEvent[] {
    if (AI_KIND_INFO[s.kind].protocol === 'anthropic') {
        const e = parseAnthropicEvent(payload);
        return e ? [e] : [];
    }
    return parseOpenAiEvent(payload);
}
