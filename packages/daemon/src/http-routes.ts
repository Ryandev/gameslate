import type http from 'node:http';
import type { Duplex } from 'node:stream';
import type { WebSocket, WebSocketServer } from 'ws';
import { allowsChange, allowsHost, type AccessPolicy } from './access.js';
import { fileRoutes, serveWebApp } from './file-routes.js';
import { hostNamesFor, hostRoutes } from './host-names.js';
import { llmRoutes } from './llm-routes.js';
import type { LlmProxy } from './llm-proxy.js';
import { packRoutes } from './pack-routes.js';
import type { PackCatalog } from './pack-views.js';
import type { PluginControl } from './plugin-control.js';
import { findRoute, type Route } from './routes.js';

/** What an HTTP request is answered from: read afresh per request, since packs, the registry
 * and the plugin control are swapped in while the daemon runs. */
export interface HttpContext {
    policy: AccessPolicy;
    webDistDir: string;
    localAssetsDir: string | undefined;
    llm: LlmProxy;
    packs: PackCatalog;
    registry: ReadonlyMap<string, string>;
    pluginControl: PluginControl | null;
    activeGameId: string | null;
    seq: number;
}

/** The request's path as the URL parser normalizes it, or null when it can't parse (`//[`, a
 * Host header with a space): sent by the client, so a refusal, never a throw. */
function pathnameOf(req: http.IncomingMessage): string | null {
    try {
        return new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`).pathname;
    } catch {
        return null;
    }
}

/** The WebSocket upgrade: only `/ws`, only to this machine's names, only from its own pages. */
export function handleUpgrade(
    policy: AccessPolicy,
    wss: WebSocketServer,
    upgrade: { req: http.IncomingMessage; socket: Duplex; head: Buffer },
    onConnection: (ws: WebSocket) => void,
): void {
    const { req, socket, head } = upgrade;
    if (pathnameOf(req) !== '/ws') {
        socket.destroy();
        return;
    }
    if (!allowsHost(policy, req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
    }
    // Enforce Origin check when browser provides Origin header (C4)
    const origin = req.headers.origin;
    const hostHeader = req.headers.host;
    if (origin && hostHeader) {
        try {
            const originHost = new URL(origin).host;
            if (originHost !== hostHeader) {
                socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
                socket.destroy();
                return;
            }
        } catch {
            socket.destroy();
            return;
        }
    }
    wss.handleUpgrade(req, socket, head, onConnection);
}

/** Every route, first match first (routes.ts); a path none takes is the web app's. Built per
 * request from what the daemon holds now. */
export function routesFor(ctx: HttpContext): Route[] {
    const authorized = (req: http.IncomingMessage) => allowsChange(ctx.policy, req);
    const { hostname, mdnsFqdn } = ctx.policy;
    return [
        ...packRoutes(ctx.packs),
        ...(ctx.pluginControl?.routes(authorized) ?? []),
        ...hostRoutes(hostNamesFor(hostname, mdnsFqdn)),
        { path: '/healthz', handle: (_req, res) => serveHealth(ctx, res) },
        ...llmRoutes(ctx.policy, ctx.llm),
        ...fileRoutes(ctx.localAssetsDir, ctx.registry),
    ];
}

export function handleHttp(
    ctx: HttpContext,
    req: http.IncomingMessage,
    res: http.ServerResponse,
): void {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!allowsHost(ctx.policy, req)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(
            "GameSlate answers only to this machine's own names and addresses. " +
                'Add another name to GAMESLATE_ALLOWED_HOSTS.',
        );
        return;
    }
    const pathname = (req.url ?? '/').split('?')[0] ?? '/';
    const found = findRoute(routesFor(ctx), req.method, pathname);
    if (found) found.route.handle(req, res, found.rest);
    else serveWebApp(req, res, ctx.webDistDir, pathname);
}

function serveHealth(ctx: HttpContext, res: http.ServerResponse): void {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
        JSON.stringify({
            ok: true,
            activeGameId: ctx.activeGameId,
            seq: ctx.seq,
            serverLlm: ctx.llm.getServerLlmStatus(),
        }),
    );
}

/**
 * The port a daemon listens on: the configured one, or the one the system gave for port 0 (tests,
 * so parallel files never collide). Throws before it listens.
 */
export function listeningPort(server: http.Server | null): number {
    const address = server?.address();
    if (!address || typeof address === 'string') throw new Error('the daemon is not listening yet');
    return address.port;
}
