import type http from 'node:http';
import { allowsChange, allowsView, type AccessPolicy } from './access.js';
import type { LlmProxy } from './llm-proxy.js';
import type { Route } from './routes.js';

/** The settings screen refreshes the quota more eagerly than a chat does. */
const SETTINGS_QUOTA_MAX_AGE_MS = 60_000;

/** The server's LLM: its quota (read, as the token's scope allows) and a chat stream (a change:
 * it spends the PC owner's quota, so it always needs the pairing token). */
export function llmRoutes(policy: AccessPolicy, llm: LlmProxy): Route[] {
    return [
        {
            method: 'GET',
            path: '/api/llm/quota',
            handle: (req, res) => void serveQuota(policy, llm, req, res),
        },
        {
            method: 'POST',
            path: '/api/llm/stream',
            handle: (req, res) => {
                if (allowsChange(policy, req)) void llm.handleStream(req, res);
                else forbid(res);
            },
        },
    ];
}

function forbid(res: http.ServerResponse): void {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Forbidden' }));
}

async function serveQuota(
    policy: AccessPolicy,
    llm: LlmProxy,
    req: http.IncomingMessage,
    res: http.ServerResponse,
): Promise<void> {
    if (!allowsView(policy, req)) {
        forbid(res);
        return;
    }
    await llm.refreshQuotaIfOlderThan(SETTINGS_QUOTA_MAX_AGE_MS);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, serverLlm: llm.getServerLlmStatus() }));
}
