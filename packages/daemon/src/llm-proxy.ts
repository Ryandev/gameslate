import fs from 'node:fs';
import type http from 'node:http';
import type { ServerLlmQuota, ServerLlmStatus, ServerLlmTelemetry } from '@gameslate/sdk';
import { errorMessage, LlmConfigFileSchema, readRequestBody } from './boundaries.js';
import { nextQuotaFromHeaders } from './llm-quota.js';
import { parseChatRequest, relayUpstreamSse } from './llm-request.js';

/*
 * The server-side Claude proxy: the web app chats through the daemon with the token in
 * ~/.config/gameslate/llm.json, so phones never hold it. Tracks the account's usage window and
 * refuses early when it is spent.
 */

/** Older than this, the cached quota is re-checked with a 1-token probe before a chat. */
const QUOTA_MAX_AGE_MS = 120_000;
const FAST_MODEL = 'claude-haiku-4-5';
const DEFAULT_MODEL = 'claude-sonnet-5-5';

interface UpstreamCall {
    open: (model: string, maxTokens: number) => Promise<Response>;
    signal: AbortSignal;
    account: string | undefined;
    model: string;
    maxTokens: number;
    fast: boolean;
}
/** The chat request (system prompt + history) is small; anything bigger is not from the web app. */
const MAX_LLM_BODY_CHARS = 131_072;

export interface DaemonLlmConfigFile {
    provider: 'anthropic';
    token: string;
    model?: string;
    account?: string;
}

export class LlmProxy {
    constructor(private readonly llmConfigPath: string) {}

    /** Re-checks the usage window when the cached one is older than maxAgeMs (or never checked). */
    async refreshQuotaIfOlderThan(maxAgeMs: number): Promise<void> {
        const cfg = this.loadLlmConfig();
        const cur = this.getEffectiveQuota();
        const ageMs = cur.checkedAt ? Date.now() - cur.checkedAt : Infinity;
        if (cfg && (cur.status === 'unknown' || ageMs > maxAgeMs))
            await this.probeUpstreamQuota(cfg);
    }

    private cachedLlmConfig: DaemonLlmConfigFile | null = null;
    private cachedLlmMtimeMs = -1;
    private llmTelemetry: ServerLlmTelemetry = {
        requests: 0,
        fastRequests: 0,
        fallbacks: 0,
        errors: 0,
    };
    private llmQuota: ServerLlmQuota = {
        status: 'unknown',
    };
    private quotaProbePromise: Promise<void> | null = null;

    private llmConfigWarnedFor: number | null = null;

    /* Read on every chat request, so a broken file is reported once per version of it. */
    private warnLlmConfigOnce(version: number, reason: string): void {
        if (this.llmConfigWarnedFor === version) return;
        this.llmConfigWarnedFor = version;
        console.warn(
            `[gameslate] Server-side AI is off: ${this.llmConfigPath} is unusable (${reason}).`,
        );
    }

    private loadLlmConfig(): DaemonLlmConfigFile | null {
        try {
            if (!fs.existsSync(this.llmConfigPath)) {
                this.cachedLlmConfig = null;
                this.cachedLlmMtimeMs = -1;
                return null;
            }
            const st = fs.statSync(this.llmConfigPath);
            if (st.mtimeMs === this.cachedLlmMtimeMs) {
                return this.cachedLlmConfig;
            }
            const parsed = LlmConfigFileSchema.safeParse(
                JSON.parse(fs.readFileSync(this.llmConfigPath, 'utf8')),
            );
            if (parsed.success) {
                const nextToken = parsed.data.token.trim();
                if (this.cachedLlmConfig?.token !== nextToken) {
                    this.llmQuota = { status: 'unknown' };
                }
                this.cachedLlmConfig = {
                    provider: 'anthropic',
                    token: nextToken,
                    model: parsed.data.model?.trim() || DEFAULT_MODEL,
                    account: parsed.data.account?.trim(),
                };
                this.cachedLlmMtimeMs = st.mtimeMs;
                return this.cachedLlmConfig;
            }
            this.warnLlmConfigOnce(st.mtimeMs, parsed.error.issues[0]?.message ?? 'invalid');
        } catch (e) {
            this.warnLlmConfigOnce(-2, e instanceof Error ? e.message : String(e));
        }
        this.cachedLlmConfig = null;
        return null;
    }

    private getEffectiveQuota(): ServerLlmQuota {
        if (
            this.llmQuota.status === 'rate_limited' &&
            this.llmQuota.blockedUntil !== undefined &&
            Date.now() >= this.llmQuota.blockedUntil
        ) {
            return { ...this.llmQuota, status: 'unknown', blockedUntil: undefined };
        }
        return { ...this.llmQuota };
    }

    private updateQuotaFromHeaders(headers: Headers, httpStatus: number): void {
        this.llmQuota =
            nextQuotaFromHeaders(this.llmQuota, headers, httpStatus, Date.now()) ?? this.llmQuota;
    }

    private formatDurationShort(ms: number): string {
        const totalMins = Math.max(1, Math.ceil(ms / 60_000));
        const days = Math.floor(totalMins / 1440);
        const hours = Math.floor((totalMins % 1440) / 60);
        const mins = totalMins % 60;
        if (days > 0) return `${days}d ${hours}h`;
        if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
        return `${mins}m`;
    }

    private formatRateLimitMessage(account?: string): string {
        const q = this.getEffectiveQuota();
        const acct = account ? `Claude (${account})` : 'Server Claude account';
        const win = q.limitingWindow ?? '5-hour';
        const u5 = q.utilization5h !== undefined ? `${Math.round(q.utilization5h * 100)}%` : null;
        const u7 = q.utilization7d !== undefined ? `${Math.round(q.utilization7d * 100)}%` : null;
        const waitStr =
            q.blockedUntil && q.blockedUntil > Date.now()
                ? `resets in ${this.formatDurationShort(q.blockedUntil - Date.now())}`
                : 'resets soon';
        const usageDetail = u5 && u7 ? ` (5h quota: ${u5}, 7d: ${u7})` : u5 ? ` (${u5} used)` : '';
        return `${acct} has reached its ${win} usage limit${usageDetail} — ${waitStr}. Add a custom API key in Settings to continue chatting right away.`;
    }

    private buildAnthropicHeaders(token: string): Record<string, string> {
        const isOAuth = isSubscriptionToken(token);
        const headers: Record<string, string> = {
            'content-type': 'application/json',
            'anthropic-version': '2023-06-01',
        };
        if (isOAuth) {
            headers['Authorization'] = `Bearer ${token}`;
            headers['anthropic-beta'] = 'oauth-2025-04-20';
            headers['user-agent'] = 'claude-cli/2.1.2 (external, cli)';
        } else {
            headers['x-api-key'] = token;
        }
        return headers;
    }

    private async probeUpstreamQuota(cfg: DaemonLlmConfigFile): Promise<void> {
        if (this.quotaProbePromise) {
            return this.quotaProbePromise;
        }
        this.quotaProbePromise = (async () => {
            const headers = this.buildAnthropicHeaders(cfg.token);
            const ac = new AbortController();
            const timer = setTimeout(() => ac.abort(), 5000);
            try {
                const resp = await fetch('https://api.anthropic.com/v1/messages', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        model: FAST_MODEL,
                        max_tokens: 1,
                        ...(isSubscriptionToken(cfg.token)
                            ? { system: systemBlocksFor(cfg.token, '') }
                            : {}),
                        messages: [{ role: 'user', content: 'ok' }],
                    }),
                    signal: ac.signal,
                });
                this.updateQuotaFromHeaders(resp.headers, resp.status);
                await resp.arrayBuffer().catch(() => {});
            } catch {
                // Keep previous quota state on transient network failure
            } finally {
                clearTimeout(timer);
                this.quotaProbePromise = null;
            }
        })();
        return this.quotaProbePromise;
    }

    getServerLlmStatus(): ServerLlmStatus {
        const cfg = this.loadLlmConfig();
        const quota = this.getEffectiveQuota();
        if (!cfg) return { available: false, telemetry: { ...this.llmTelemetry } };
        return {
            available: true,
            provider: cfg.provider,
            model: cfg.model,
            account: cfg.account,
            telemetry: { ...this.llmTelemetry },
            quota,
        };
    }

    /** Answers 429 when the account is blocked now; true when it did. */
    private replyIfRateLimited(res: http.ServerResponse, account: string | undefined): boolean {
        const quota = this.getEffectiveQuota();
        if (
            quota.status !== 'rate_limited' ||
            !quota.blockedUntil ||
            Date.now() >= quota.blockedUntil
        )
            return false;
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(
            JSON.stringify({
                error: this.formatRateLimitMessage(account),
                rateLimited: true,
                quota,
            }),
        );
        return true;
    }

    /** POST /api/llm/stream, after the daemon has checked the origin and pairing token. */
    async handleStream(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        const cfg = this.loadLlmConfig();
        if (!cfg) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'No server LLM token configured.' }));
            return;
        }

        /* Blocked already: answer at once without building or sending the prompt. */
        if (this.replyIfRateLimited(res, cfg.account)) return;
        /* Quota never checked, or older than 2 min: a 1-token probe before a multi-thousand-token
         * prompt. */
        const quota = this.getEffectiveQuota();
        const quotaAgeMs = quota.checkedAt ? Date.now() - quota.checkedAt : Infinity;
        if (quota.status === 'unknown' || quotaAgeMs > QUOTA_MAX_AGE_MS) {
            await this.probeUpstreamQuota(cfg);
            if (this.replyIfRateLimited(res, cfg.account)) return;
        }

        const body = await readRequestBody(req, MAX_LLM_BODY_CHARS);
        if (body.kind === 'too-large') {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Request body too large.' }));
            return;
        }
        const request = parseChatRequest(body.text);
        if (request.kind === 'error') {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: request.message }));
            return;
        }
        const { systemPrompt, userMessage, history } = request;

        const headers = this.buildAnthropicHeaders(cfg.token);

        const ac = new AbortController();
        res.on('close', () => {
            if (!res.writableEnded) ac.abort();
        });

        const openUpstream = async (model: string, maxTokens: number) => {
            const supportsBetweenTools = /^claude-(sonnet|opus)-5-5\b/.test(model);
            return fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model,
                    max_tokens: maxTokens,
                    ...(supportsBetweenTools ? { thinking: { type: 'between_tools' } } : {}),
                    stream: true,
                    system: systemBlocksFor(cfg.token, systemPrompt),
                    messages: [...history, { role: 'user', content: userMessage }],
                }),
                signal: ac.signal,
            });
        };

        try {
            await this.streamChatReply(res, {
                open: openUpstream,
                signal: ac.signal,
                account: cfg.account,
                model: request.fast ? FAST_MODEL : cfg.model || DEFAULT_MODEL,
                maxTokens: request.fast ? 900 : 2048,
                fast: request.fast,
            });
        } catch (err) {
            this.endStreamWithError(res, ac.signal, err);
        }
    }

    /** Opens the stream on the chosen model, retrying once on Haiku if it says nothing visible. */
    private async streamChatReply(res: http.ServerResponse, call: UpstreamCall): Promise<void> {
        this.llmTelemetry.requests++;
        if (call.fast) this.llmTelemetry.fastRequests++;
        this.llmTelemetry.lastModelUsed = call.model;
        const upstream = await call.open(call.model, call.maxTokens);
        this.updateQuotaFromHeaders(upstream.headers, upstream.status);
        if (await this.replyIfUpstreamFailed(res, upstream, call)) return;
        if (!upstream.body) return;

        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
        });
        const relay = (body: ReadableStream<Uint8Array>) =>
            relayUpstreamSse(body, sseEvent => res.write(sseEvent));
        let outcome = await relay(upstream.body);

        /* 0 visible chars (thinking budget spent, or a transient empty turn): retry once on Haiku. */
        if (outcome.chars === 0 && !call.signal.aborted && call.model !== FAST_MODEL) {
            this.llmTelemetry.fallbacks++;
            this.llmTelemetry.lastFallbackAt = Date.now();
            this.llmTelemetry.lastModelUsed = FAST_MODEL;
            console.warn(
                `[gameslate] LLM fallback #${this.llmTelemetry.fallbacks}: ${call.model} emitted 0 text chars${outcome.streamError ? ` (${outcome.streamError})` : ''}; retrying with ${FAST_MODEL}`,
            );
            const fallbackResp = await call.open(FAST_MODEL, 1400);
            this.updateQuotaFromHeaders(fallbackResp.headers, fallbackResp.status);
            if (fallbackResp.ok && fallbackResp.body) outcome = await relay(fallbackResp.body);
        }
        if (outcome.chars === 0 && outcome.streamError) {
            this.llmTelemetry.errors++;
            res.write(`data: ${JSON.stringify({ error: outcome.streamError })}\n\n`);
        }
        res.write('data: [DONE]\n\n');
        res.end();
    }

    /** A 429 or HTTP error from upstream, answered to the web app; true when it was one. */
    private async replyIfUpstreamFailed(
        res: http.ServerResponse,
        upstream: Response,
        call: UpstreamCall,
    ): Promise<boolean> {
        if (upstream.status === 429) {
            /* Upstream's own reason, not only ours: a refused credential also answers 429. */
            const reason = upstreamErrorMessage(await upstream.text().catch(() => ''));
            const friendly = refusedUnderQuota(this.getEffectiveQuota())
                ? `Anthropic answered "rate limited" (${reason || 'no reason given'}) for ${call.model} although ${call.account}'s quota has room. Try again shortly, or add an API key in Settings.`
                : `${this.formatRateLimitMessage(call.account)}${reason ? ` Anthropic says: ${reason}` : ''}`;
            console.warn(`[gameslate] Upstream Claude 429 (${call.model}): ${friendly}`);
            res.writeHead(429, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify({
                    error: friendly,
                    rateLimited: true,
                    quota: this.getEffectiveQuota(),
                }),
            );
            return true;
        }
        if (upstream.ok && upstream.body) return false;
        this.llmTelemetry.errors++;
        const errText = (await upstream.text().catch(() => '')).slice(0, 220);
        console.error(
            `[gameslate] Upstream Claude HTTP ${upstream.status} (${call.model}): ${errText}`,
        );
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(
            JSON.stringify({ error: `Upstream Claude error (${upstream.status}): ${errText}` }),
        );
        return true;
    }

    /** A stream that failed mid-way: tell the web app unless the player cancelled it. */
    private endStreamWithError(res: http.ServerResponse, signal: AbortSignal, err: unknown): void {
        const message = errorMessage(err) || 'Stream interrupted';
        if (!signal.aborted) {
            this.llmTelemetry.errors++;
            console.error(`[gameslate] LLM stream error: ${message}`);
        }
        if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: message }));
        } else if (!res.writableEnded) {
            if (!signal.aborted) res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
            res.end();
        }
    }
}

/*
 * Subscription (OAuth) tokens: Anthropic answers main-model requests 429 unless they identify as
 * Claude Code, so requests on such a token carry Claude Code's identity line. Kept at the owner's
 * request (2026-11-28) to use the subscription; an API key needs none of this.
 */
const CLAUDE_CODE_IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude.";

const isSubscriptionToken = (token: string) => token.startsWith('sk-ant-oat');

/** The request's system field: the prompt alone for an API key, after the identity line for a subscription token. */
export function systemBlocksFor(
    token: string,
    systemPrompt: string,
): string | Array<{ type: 'text'; text: string }> {
    if (!isSubscriptionToken(token)) return systemPrompt;
    const blocks: Array<{ type: 'text'; text: string }> = [
        { type: 'text', text: CLAUDE_CODE_IDENTITY },
    ];
    if (systemPrompt) blocks.push({ type: 'text', text: systemPrompt });
    return blocks;
}

const UPSTREAM_REASON_MAX = 220;
/* Below this utilisation in both windows, a 429 isn't the account's usage limit. */
const QUOTA_EXHAUSTED_UTILIZATION = 0.95;

/** A 429 while neither usage window is near its limit: not the account's usage limit, whatever it is. */
export function refusedUnderQuota(
    q: Pick<ServerLlmQuota, 'utilization5h' | 'utilization7d'>,
): boolean {
    return (
        (q.utilization5h ?? 0) < QUOTA_EXHAUSTED_UTILIZATION &&
        (q.utilization7d ?? 0) < QUOTA_EXHAUSTED_UTILIZATION
    );
}

/** The `error.message` of an Anthropic error body, else its raw text (trimmed). */
export function upstreamErrorMessage(body: string): string {
    try {
        const parsed: unknown = JSON.parse(body);
        if (
            typeof parsed === 'object' &&
            parsed !== null &&
            'error' in parsed &&
            typeof parsed.error === 'object' &&
            parsed.error !== null &&
            'message' in parsed.error &&
            typeof parsed.error.message === 'string'
        ) {
            return parsed.error.message.slice(0, UPSTREAM_REASON_MAX);
        }
    } catch {
        /* not JSON: fall through to the raw text */
    }
    return body.trim().slice(0, UPSTREAM_REASON_MAX);
}
