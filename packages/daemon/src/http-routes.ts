import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import path from 'node:path';
import type { ServedPackData } from '@gameslate/sdk';
import type { WebSocket, WebSocketServer } from 'ws';
import { allowsChange, allowsHost, allowsView, type AccessPolicy } from './access.js';
import { handleHostRoutes, hostNamesFor } from './host-names.js';
import type { LlmProxy } from './llm-proxy.js';
import type { PackCatalog } from './pack-views.js';
import type { PluginControl } from './plugin-control.js';
import {
    ifNoneMatchHas,
    mimeTypeFor,
    sendFile,
    statOrNull,
    variesByEncoding,
} from './static-files.js';

/** The settings screen refreshes the quota more eagerly than a chat does. */
const SETTINGS_QUOTA_MAX_AGE_MS = 60_000;

const STRICT_CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob: https://cdn.jsdelivr.net https://raw.githubusercontent.com",
    "media-src 'self' data: blob:",
    "connect-src 'self' ws: wss: http://*.local:* https://api.anthropic.com https://generativelanguage.googleapis.com https://openrouter.ai https://cdn.jsdelivr.net https://raw.githubusercontent.com",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
].join('; ');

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

/** A registry file (`games/<gameId>/…`) from the plugin that carries that game, or null. Rooted
 * at that plugin's `registry/`, so a path can't reach another plugin's files. */
export function registryFile(registry: ReadonlyMap<string, string>, rel: string): string | null {
    const gameId = /^games\/([^/?]+)\//.exec(rel)?.[1];
    const root = gameId === undefined ? undefined : registry.get(gameId);
    if (gameId === undefined || root === undefined) return null;
    return safeStaticFile(root, rel);
}

function safeStaticFile(rootDir: string, urlPath: string): string | null {
    let decoded: string;
    try {
        decoded = decodeURIComponent(urlPath.split('?')[0] ?? '');
    } catch {
        return null; // malformed percent-encoding (e.g. `%E0`) must 404, not throw out of the handler
    }
    const cleanRel = decoded.replace(/^\/+/, '');
    const resolvedRoot = path.resolve(rootDir);
    const candidate = path.resolve(resolvedRoot, cleanRel || 'index.html');
    if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
        return null;
    }
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
    }
    return null;
}

/** The WebSocket upgrade: only `/ws`, only to this machine's names, only from its own pages. */
export function handleUpgrade(
    policy: AccessPolicy,
    wss: WebSocketServer,
    upgrade: { req: http.IncomingMessage; socket: Duplex; head: Buffer },
    onConnection: (ws: WebSocket) => void,
): void {
    const { req, socket, head } = upgrade;
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (url.pathname !== '/ws') {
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

/** Packs and the cog's plugin and job routes; false when the path is none of them. */
function handlePluginApi(
    ctx: HttpContext,
    req: http.IncomingMessage,
    res: http.ServerResponse,
    pathname: string,
): boolean {
    if (pathname.startsWith('/api/packs/') && req.method === 'GET') {
        servePack(ctx.packs, req, res, decodeURIComponent(pathname.slice('/api/packs/'.length)));
        return true;
    }
    const authorized = () => allowsChange(ctx.policy, req);
    return ctx.pluginControl?.handle(req, res, pathname, authorized) ?? false;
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
    const rawUrl = req.url ?? '/';
    const pathname = rawUrl.split('?')[0] ?? '/';
    if (handlePluginApi(ctx, req, res, pathname)) return;
    const { hostname, mdnsFqdn } = ctx.policy;
    if (handleHostRoutes(req, res, pathname, hostNamesFor(hostname, mdnsFqdn))) return;
    if (rawUrl === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
            JSON.stringify({
                ok: true,
                activeGameId: ctx.activeGameId,
                seq: ctx.seq,
                serverLlm: ctx.llm.getServerLlmStatus(),
            }),
        );
    } else if (pathname === '/api/llm/quota' && req.method === 'GET') {
        void serveQuota(ctx, req, res);
    } else if (pathname === '/api/llm/stream' && req.method === 'POST') {
        if (allowsChange(ctx.policy, req)) void ctx.llm.handleStream(req, res);
        else {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Forbidden' }));
        }
    } else if (pathname.startsWith('/local-assets/') && ctx.localAssetsDir) {
        serveLocalAsset(req, res, ctx.localAssetsDir, pathname.slice('/local-assets/'.length));
    } else if (rawUrl.startsWith('/registry/')) {
        /* each game's map data, from the plugin that carries it (H11) */
        serveFile(req, res, registryFile(ctx.registry, rawUrl.slice('/registry/'.length)), {
            'Cache-Control': 'no-cache',
        });
    } else {
        serveWebApp(req, res, ctx.webDistDir, pathname);
    }
}

async function serveQuota(
    ctx: HttpContext,
    req: http.IncomingMessage,
    res: http.ServerResponse,
): Promise<void> {
    if (!allowsView(ctx.policy, req)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Forbidden' }));
        return;
    }
    await ctx.llm.refreshQuotaIfOlderThan(SETTINGS_QUOTA_MAX_AGE_MS);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, serverLlm: ctx.llm.getServerLlmStatus() }));
}

/** A file under a served root, or 404 when it isn't one (safeStaticFile refuses traversal). */
function serveFile(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    file: string | null,
    headers: Record<string, string>,
): void {
    if (!file) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
    }
    sendFile(req, res, file, headers);
}

/* Maps, icons and renders extracted from the player's own files (never committed). Re-extraction
 * overwrites them under the same URL, so devices always revalidate (a cheap 304 via ETag). */
function serveLocalAsset(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    root: string,
    rel: string,
): void {
    const file = safeStaticFile(root, rel);
    if (!file) {
        serveFile(req, res, null, {});
        return;
    }
    const st = statOrNull(file);
    if (!st) {
        serveFile(req, res, null, {});
        return;
    }
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    if (ifNoneMatchHas(req.headers['if-none-match'], etag)) {
        res.writeHead(304, {
            'Content-Type': mimeTypeFor(file),
            'Cache-Control': 'no-cache',
            ETag: etag,
            ...(variesByEncoding(file, st.size) ? { Vary: 'Accept-Encoding' } : {}),
        });
        res.end();
        return;
    }
    serveFile(req, res, file, { 'Cache-Control': 'no-cache', ETag: etag });
}

/* The hash-routed SPA serves index.html only at `/`; unknown paths 404. Built assets are
 * content-hashed, so they cache forever; the HTML never does and carries the CSP. */
function serveWebApp(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    webDistDir: string,
    pathname: string,
): void {
    const isIndex = pathname === '/' || pathname === '/index.html';
    const file = safeStaticFile(webDistDir, isIndex ? 'index.html' : pathname);
    const isHtml = file !== null && path.extname(file).toLowerCase() === '.html';
    serveFile(
        req,
        res,
        file,
        isHtml
            ? { 'Cache-Control': 'no-cache', 'Content-Security-Policy': STRICT_CSP }
            : { 'Cache-Control': 'public, max-age=31536000, immutable' },
    );
}

/**
 * A game's pack data; 404 for a game no loaded plugin covers, 500 when its extracted labels are
 * broken. A rebuild changes the labels in it, so devices revalidate every time (a 304 by ETag).
 */
function servePack(
    packs: PackCatalog,
    req: http.IncomingMessage,
    res: http.ServerResponse,
    gameId: string,
): void {
    const json = { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' };
    let data: ServedPackData | undefined;
    try {
        data = packs.findData(gameId);
    } catch (e) {
        const error = `${gameId}: ${e instanceof Error ? e.message : String(e)}`;
        console.error(`[packs] ${error}`);
        res.writeHead(500, json);
        res.end(JSON.stringify({ error }));
        return;
    }
    if (!data) {
        res.writeHead(404, json);
        res.end(JSON.stringify({ error: `No plugin provides ${gameId}` }));
        return;
    }
    const body = JSON.stringify(data);
    const etag = `"${crypto.createHash('sha1').update(body).digest('hex')}"`;
    if (ifNoneMatchHas(req.headers['if-none-match'], etag)) {
        res.writeHead(304, { ...json, ETag: etag });
        res.end();
        return;
    }
    res.writeHead(200, { ...json, ETag: etag });
    res.end(body);
}
