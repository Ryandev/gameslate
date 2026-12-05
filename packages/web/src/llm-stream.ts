import { ServerLlmQuotaSchema, type ServerLlmQuota } from '@gameslate/sdk';
import { z } from 'zod';
import { sanitizeChatHistoryForLlm, type ChatTurn, type LlmSettings } from './llm.js';

/*
 * Streaming chat replies: through the daemon's /api/llm/stream proxy, or straight from the
 * player's own Gemini / Claude / OpenRouter key. Every streamed event is untrusted JSON, so each
 * provider's event shape is checked here and turned into a text delta, an error, or nothing.
 */

export type StreamEvent = { text: string } | { error: string } | null;

export class LlmRateLimitError extends Error {
    readonly quota?: ServerLlmQuota;
    constructor(message: string, quota?: ServerLlmQuota) {
        super(message);
        this.name = 'LlmRateLimitError';
        this.quota = quota;
    }
}

export function formatQuotaWait(blockedUntil?: number): string {
    if (!blockedUntil || blockedUntil <= Date.now()) return 'soon';
    const totalMins = Math.max(1, Math.ceil((blockedUntil - Date.now()) / 60_000));
    const days = Math.floor(totalMins / 1440);
    const hours = Math.floor((totalMins % 1440) / 60);
    const mins = totalMins % 60;
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    return `${mins}m`;
}

/** The SSE `data:` payloads in one line of a stream: none for comments, blanks and [DONE]. */
export function ssePayload(rawLine: string): unknown {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return undefined;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return undefined;
    try {
        return JSON.parse(payload);
    } catch {
        /* A keep-alive or partial line carries no event; the stream continues. */
        return undefined;
    }
}

/** Splits a byte stream into lines (the last one may lack a newline) and yields each payload. */
async function consumeSse(
    resp: Response,
    onEvent: (event: StreamEvent) => void,
    parse: (payload: unknown) => StreamEvent,
): Promise<void> {
    if (!resp.body) return;
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    const processLine = (line: string): void => {
        const payload = ssePayload(line);
        if (payload !== undefined) onEvent(parse(payload));
    };
    for (;;) {
        const { value, done } = await reader.read();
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
}

const ServerEventSchema = z.object({ text: z.unknown(), error: z.unknown() }).partial();

/** The daemon proxy's own events: `{text}` deltas or `{error}`. */
export function parseServerEvent(payload: unknown): StreamEvent {
    const r = ServerEventSchema.safeParse(payload);
    if (!r.success) return null;
    if (typeof r.data.error === 'string' && r.data.error) return { error: r.data.error };
    return typeof r.data.text === 'string' ? { text: r.data.text } : null;
}

const GeminiEventSchema = z.object({
    candidates: z
        .array(
            z.object({
                content: z.object({ parts: z.array(z.unknown()).optional() }).optional(),
            }),
        )
        .optional(),
});
const GeminiPartSchema = z.object({ text: z.string(), thought: z.unknown().optional() });

/** One Gemini chunk; the model's "thought" parts are left out of the reply. */
export function parseGeminiEvent(payload: unknown): StreamEvent {
    const r = GeminiEventSchema.safeParse(payload);
    if (!r.success) return null;
    const text = (r.data.candidates?.[0]?.content?.parts ?? [])
        .flatMap(p => {
            const part = GeminiPartSchema.safeParse(p);
            return part.success && !part.data.thought ? [part.data.text] : [];
        })
        .join('');
    return text ? { text } : null;
}

const AnthropicEventSchema = z.union([
    z.object({ type: z.literal('error'), error: z.unknown().optional() }),
    z.object({
        type: z.literal('content_block_delta'),
        delta: z.object({ text: z.string().optional() }),
    }),
]);
const AnthropicErrorSchema = z.object({ message: z.string() });

export function parseAnthropicEvent(payload: unknown): StreamEvent {
    const r = AnthropicEventSchema.safeParse(payload);
    if (!r.success) return null;
    if (r.data.type === 'error') {
        const detail = AnthropicErrorSchema.safeParse(r.data.error);
        return { error: detail.success ? detail.data.message : 'Claude stream error' };
    }
    const text = r.data.delta.text;
    return text ? { text } : null;
}

const OpenRouterEventSchema = z.object({
    choices: z.array(z.object({ delta: z.object({ content: z.unknown() }).optional() })),
});

export function parseOpenRouterEvent(payload: unknown): StreamEvent {
    const r = OpenRouterEventSchema.safeParse(payload);
    const content = r.success ? r.data.choices[0]?.delta?.content : undefined;
    return typeof content === 'string' ? { text: content } : null;
}

const ServerErrorBodySchema = z.object({
    error: z.string().optional(),
    quota: z.unknown().optional(),
    rateLimited: z.unknown().optional(),
});

export interface ServerErrorBody {
    message: string;
    quota?: ServerLlmQuota;
    rateLimited: boolean;
}

/** A non-2xx reply from /api/llm/stream: JSON `{error, quota, rateLimited}`, or any text. */
export function parseServerErrorBody(status: number, bodyText: string): ServerErrorBody {
    const out: ServerErrorBody = { message: bodyText.slice(0, 240), rateLimited: status === 429 };
    let json: unknown;
    try {
        json = JSON.parse(bodyText);
    } catch {
        /* A proxy or crash page, not the daemon's JSON: show its text as is. */
        return out;
    }
    const r = ServerErrorBodySchema.safeParse(json);
    if (!r.success) return out;
    if (r.data.error) out.message = r.data.error;
    const quota = ServerLlmQuotaSchema.safeParse(r.data.quota);
    if (quota.success) out.quota = quota.data;
    if (r.data.rateLimited) out.rateLimited = true;
    return out;
}

const deliver =
    (onChunk: (delta: string) => void) =>
    (event: StreamEvent): void => {
        if (!event) return;
        if ('error' in event) throw new Error(event.error);
        onChunk(event.text);
    };

export async function streamServerLlmReply(params: {
    pairingToken?: string;
    systemPrompt: string;
    history: ChatTurn[];
    userMessage: string;
    fast?: boolean;
    onChunk: (delta: string) => void;
    onQuotaUpdate?: (quota: ServerLlmQuota) => void;
    signal?: AbortSignal;
}): Promise<void> {
    const {
        pairingToken,
        systemPrompt,
        history,
        userMessage,
        fast,
        onChunk,
        onQuotaUpdate,
        signal,
    } = params;
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (pairingToken) headers['x-gameslate-token'] = pairingToken;

    const resp = await fetch('/api/llm/stream', {
        method: 'POST',
        headers,
        body: JSON.stringify({
            systemPrompt,
            history: sanitizeChatHistoryForLlm(history),
            userMessage,
            fast: Boolean(fast),
        }),
        signal,
    });

    if (!resp.ok) {
        const body = parseServerErrorBody(resp.status, await resp.text().catch(() => ''));
        if (body.quota) onQuotaUpdate?.(body.quota);
        if (body.rateLimited) {
            throw new LlmRateLimitError(
                body.message || 'Claude usage limit reached — please try again after reset.',
                body.quota,
            );
        }
        throw new Error(body.message || `Server LLM error (${resp.status})`);
    }
    await consumeSse(resp, deliver(onChunk), parseServerEvent);
}

interface DirectRequest {
    url: string;
    headers: Record<string, string>;
    body: unknown;
    errorLabel: string;
    parse: (payload: unknown) => StreamEvent;
}

type Turn = { role: 'user' | 'assistant'; content: string };

function geminiRequest(
    key: string,
    model: string,
    systemPrompt: string,
    turns: Turn[],
): DirectRequest {
    return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            model || 'gemini-2.5-flash',
        )}:streamGenerateContent?alt=sse`,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: {
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: turns.map(t => ({
                role: t.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: t.content }],
            })),
        },
        errorLabel: 'Gemini',
        parse: parseGeminiEvent,
    };
}

function anthropicRequest(
    key: string,
    { settingsModel, fast }: { settingsModel: string; fast: boolean },
    systemPrompt: string,
    turns: Turn[],
): DirectRequest {
    const model = fast ? 'claude-haiku-4-5' : settingsModel || 'claude-sonnet-5-5';
    const supportsBetweenTools = /^claude-(sonnet|opus)-5-5\b/.test(model);
    return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
            'content-type': 'application/json',
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: {
            model,
            max_tokens: fast ? 1200 : 2048,
            ...(supportsBetweenTools ? { thinking: { type: 'between_tools' } } : {}),
            stream: true,
            system: systemPrompt,
            messages: turns,
        },
        errorLabel: 'Claude',
        parse: parseAnthropicEvent,
    };
}

function openRouterRequest(
    key: string,
    model: string,
    systemPrompt: string,
    turns: Turn[],
): DirectRequest {
    return {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
        body: {
            model: model || 'google/gemini-2.5-flash',
            stream: true,
            messages: [{ role: 'system', content: systemPrompt }, ...turns],
        },
        errorLabel: 'OpenRouter',
        parse: parseOpenRouterEvent,
    };
}

/** The request for the player's own key; exported so each provider's body can be tested. */
export function directRequest(
    settings: LlmSettings,
    fast: boolean,
    systemPrompt: string,
    turns: Turn[],
): DirectRequest {
    const key = settings.apiKey.trim();
    switch (settings.provider) {
        case 'gemini':
            return geminiRequest(key, settings.model, systemPrompt, turns);
        case 'anthropic':
            return anthropicRequest(
                key,
                { settingsModel: settings.model, fast },
                systemPrompt,
                turns,
            );
        case 'openrouter':
            return openRouterRequest(key, settings.model, systemPrompt, turns);
    }
}

export async function streamLlmReply(params: {
    settings: LlmSettings;
    systemPrompt: string;
    history: ChatTurn[];
    userMessage: string;
    fast?: boolean;
    onChunk: (delta: string) => void;
    signal?: AbortSignal;
}): Promise<void> {
    const { settings, systemPrompt, history, userMessage, fast, onChunk, signal } = params;
    if (!settings.apiKey.trim()) throw new Error('No API key configured.');
    const turns: Turn[] = [
        ...sanitizeChatHistoryForLlm(history),
        { role: 'user', content: userMessage },
    ];
    const req = directRequest(settings, Boolean(fast), systemPrompt, turns);
    const resp = await fetch(req.url, {
        method: 'POST',
        headers: req.headers,
        body: JSON.stringify(req.body),
        signal,
    });
    if (!resp.ok) {
        throw new Error(
            `${req.errorLabel} error (${resp.status}): ${(await resp.text()).slice(0, 200)}`,
        );
    }
    await consumeSse(resp, deliver(onChunk), req.parse);
}
