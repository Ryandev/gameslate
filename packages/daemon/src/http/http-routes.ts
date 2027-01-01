import type { EventEmitter } from 'node:events';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import type { WebSocket, WebSocketServer } from 'ws';
import createDebug from 'debug';
import { handleWsConnection, type WsHost } from './ws-session.js';
import { addressKey } from './ws-limits.js';
import type { DiscResponse, DiscStatus } from '@mabelguide/sdk';
import { allowsHost, fromOwnPage, type AccessPolicy } from '../network/access.js';
import { contentSecurityPolicy, fileRoutes, serveWebApp } from './file-routes.js';
import type { GuideRoutes } from '../guides/guide-routes.js';
import { hostNamesFor, hostRoutes } from '../network/host-names.js';
import { packRoutes } from './pack-routes.js';
import type { PackCatalog } from '../pack/pack-views.js';
import type { PluginControl } from '../plugins/control.js';
import type { ProblemRoutes } from '../problems/problem-routes.js';
import { findRoute, type Route } from './routes.js';
import { daemonLoop } from '../loop-watch.js';
import type { NetworkAccess } from '../network/network-access.js';
import { ONLY_PC, refusalFor, type Asker, type Pairing } from '../pairing/pairing.js';
import { appBuildRoutes } from './app-build.js';
import { connectRoutes, type ConnectPhone } from '../pairing/connect-phone.js';
import type { BuildQuestion } from '../plugins/build-question.js';
import type { UpdateRoutes } from '../updates/update-routes.js';
import os from 'node:os';
import type { UninstallRoutes } from '../cli/uninstall.js';
import { mapsDeleteDepsOf, mapsDeleteRoutes } from './maps-delete-routes.js';
import { NO_RESTART, restartRoutes, type RestartControl } from './restart-routes.js';
import { storageRoutes } from './storage-routes.js';
import {
    certificateRoutes,
    landingRoutes,
    oneNameLocation,
    sendToLanding,
    wayOf,
    type HttpsFacts,
} from '../tls/landing-routes.js';

/** What an HTTP request is answered from: read afresh per request, since packs, the registry
 * and the plugin control are swapped in while the daemon runs. */
export interface HttpContext {
    policy: AccessPolicy;
    webDistDir: string;
    localAssetsDir: string | undefined;
    packs: PackCatalog;
    registry: ReadonlyMap<string, string>;
    pluginControl: PluginControl | null;
    /** the problem records' routes (docs/specs/reports.md) */
    problems: ProblemRoutes | null;
    /** the player's saved guides (docs/specs/guides.md): their routes, and the frames the page allows */
    guides: Pick<GuideRoutes, 'routes' | 'frameOrigins'>;
    /** Settings → Updates' routes (docs/specs/updates.md) */
    updates: UpdateRoutes;
    /** Settings → Uninstall Mabel's routes (docs/specs/uninstall.md) */
    uninstall: Pick<UninstallRoutes, 'routes'>;
    /** Settings → Restart Mabel: whether it is offered here, and the ask (STEAMENTRY-10) */
    restart?: RestartControl;
    activeGameId: string | null;
    seq: number;
    /** the game disc the PC reads on Windows, or null elsewhere (DISC-02..05) */
    disc: () => DiscStatus | null;
    /** Settings' network switch's routes (network-access.ts) */
    network: Pick<NetworkAccess, 'routes'>;
    /** the https name and Mabel's certificate (tls/), null until https first starts */
    https: HttpsFacts;
    /** who may change what the PC runs or reads (pairing.ts) */
    pairing: Pairing;
    /** the PC's ask for the Connect a phone or tablet card (FIRSTRUN-04); absent where nothing asks */
    connect?: ConnectPhone;
    /** the memory of a "Not now" to the build question (FIRSTRUN-12) */
    buildQuestion?: BuildQuestion;
}

const debug = createDebug('mabel:ws');

/** The request's path as the URL parser normalizes it, or null when it can't parse (`//[`, a
 * Host header with a space): sent by the client, so a refusal, never a throw. */
function pathnameOf(req: http.IncomingMessage): string | null {
    try {
        return new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`).pathname;
    } catch {
        /* Recovered: an unparseable request URL has no path, so the caller gets null and refuses
         * the request */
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
    try {
        upgradeChecked(policy, wss, upgrade, onConnection);
    } catch (e) {
        /* Recovered: like a route's throw: logged, and only this socket closes */
        console.error(`[mabel] WebSocket upgrade for ${upgrade.req.url} failed:`, e);
        upgrade.socket.destroy();
    }
}

function upgradeChecked(
    policy: AccessPolicy,
    wss: WebSocketServer,
    upgrade: { req: http.IncomingMessage; socket: Duplex; head: Buffer },
    onConnection: (ws: WebSocket) => void,
): void {
    const { req, socket, head } = upgrade;
    /* the live socket is the app's: never over the network's plain http (PAIRING-03) */
    if (pathnameOf(req) !== '/ws' || wayOf(req) === 'network-http') {
        socket.destroy();
        return;
    }
    if (!allowsHost(policy, req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
    }
    /* another site's page may not open the live socket: it could change pins (access.ts) */
    if (!fromOwnPage(req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
    }
    wss.handleUpgrade(req, socket, head, onConnection);
}

/**
 * Gives a server (an address's http server, or the https server: listeners.ts) the daemon's
 * requests and WebSocket upgrades. While the switch is off, a connection from the network is
 * closed unanswered: one can arrive only in the moment before the network's listener closes
 * (NETWORK-04).
 */
export function serveOn(
    server: EventEmitter,
    daemon: {
        network: () => Pick<NetworkAccess, 'admits'>;
        context: () => HttpContext;
        wss: WebSocketServer;
        ws: WsHost;
    },
): void {
    server.on('request', (req: http.IncomingMessage, res: http.ServerResponse) => {
        if (!daemon.network().admits(req.socket)) return void req.socket.destroy();
        handleHttp(daemon.context(), req, res);
    });
    server.on('upgrade', (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
        if (!daemon.network().admits(req.socket)) return void socket.destroy();
        const address = addressKey(req.socket.remoteAddress);
        const { sockets } = daemon.ws;
        const context = daemon.context();
        /* a paired device's live socket is kept, to close when it's removed (PAIRING-14); each
         * message is checked against who opened it (WS_MESSAGE_WHO). Asked before the count, so a
         * stranger takes no place from the PC and the paired */
        const asker = context.pairing.askerOf(req);
        /* only a paired device or the PC gets the live socket, whose first message holds the
         * state and the player's pins and notes (PAIRING-69): over https, and over loopback http
         * that isn't the PC. Refused before it takes a place from those who may */
        if (asker.kind === 'unpaired') {
            socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }
        const admission = sockets.check(address, asker.kind);
        if (admission !== 'ok') {
            debug('socket from %s refused: %s', address, admission);
            sockets.noteRefused(admission);
            socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }
        handleUpgrade(context.policy, daemon.wss, { req, socket, head }, ws => {
            ws.once('close', sockets.open(address, asker.kind));
            handleWsConnection(daemon.ws, ws, asker);
        });
    });
}

/** Every route, first match first (routes.ts); a path none takes is the web app's. Built per
 * request from what the daemon holds now. */
export function routesFor(ctx: HttpContext): Route[] {
    const { hostname, mdnsFqdn } = ctx.policy;
    return [
        ...packRoutes(ctx.packs),
        ...(ctx.pluginControl?.routes(req => ctx.pairing.askerOf(req).kind !== 'unpaired') ?? []),
        ...(ctx.pluginControl ? mapsDeleteRoutes(mapsDeleteDepsOf(ctx.pluginControl)) : []),
        ...(ctx.problems?.routes() ?? []),
        ...ctx.guides.routes(),
        ...ctx.updates.routes(),
        ...ctx.uninstall.routes(),
        ...restartRoutes(ctx.restart ?? NO_RESTART),
        ...storageRoutes({ home: os.homedir(), localAssetsDir: ctx.localAssetsDir }),
        ...ctx.network.routes(),
        ...ctx.pairing.routes(),
        ...(ctx.connect ? connectRoutes(ctx.connect, ONLY_PC) : []),
        ...(ctx.buildQuestion?.routes() ?? []),
        ...hostRoutes(hostNamesFor(hostname, mdnsFqdn)),
        ...appBuildRoutes(ctx.webDistDir),
        { path: '/healthz', who: 'pc', handle: (_req, res) => serveHealth(ctx, res) },
        {
            method: 'GET',
            path: '/api/disc',
            who: 'paired',
            handle: (_req, res) => serveDisc(ctx, res),
        },
        ...certificateRoutes(ctx.https),
        ...fileRoutes(ctx.localAssetsDir, ctx.registry),
    ];
}

/** `table` is the routes asked: `routesFor`, unless a test puts a spy on each `handle`. */
export function handleHttp(
    ctx: HttpContext,
    req: http.IncomingMessage,
    res: http.ServerResponse,
    table: (ctx: HttpContext) => Route[] = routesFor,
): void {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!allowsHost(ctx.policy, req)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(
            "Mabel answers only to this machine's own names and addresses. " +
                'Add another name to MABEL_ALLOWED_HOSTS.',
        );
        return;
    }
    const pathname = (req.url ?? '/').split('?')[0] ?? '/';
    try {
        const way = wayOf(req);
        if (way === 'network-http') return answerNetworkHttp(ctx, req, res, pathname);
        const moved =
            way === 'tls' && req.method === 'GET' ? oneNameLocation(ctx.https, req) : null;
        if (moved !== null) {
            res.writeHead(302, { Location: moved, 'Cache-Control': 'no-store' });
            res.end();
            return;
        }
        /* every request asks who it's from: a paired device's connection is kept to close at
         * Remove (PAIRING-14), and the route's `who` is enforced here, before it runs
         * (PAIRING-16, 27) */
        const asker = ctx.pairing.askerOf(req);
        const found = findRoute(table(ctx), req.method, pathname);
        if (!found) return serveUnrouted(ctx, { req, res }, { pathname, asker });
        const refusal = refusalFor(found.route.who, asker);
        if (refusal !== null) return refuse(res, found.route, refusal);
        runRoute(found, req, res);
    } catch (e) {
        /* Recovered: a route that throws is logged and answered 500 (answerFailedRoute) instead of
         * crashing the server */
        answerFailedRoute(req, res, e);
    }
}

/* A path no route takes (PAIRING-70, item 1): under /api/ it is a 404 as JSON, never the page;
 * anywhere else the web app's own file. The app's files are the build's and hold nothing of the
 * player, so an unpaired asker gets them, but with the strict policy: the sites of the guides the
 * player saved stay out of what it is sent (the page reloads its document once paired). */
function serveUnrouted(
    ctx: HttpContext,
    served: { req: http.IncomingMessage; res: http.ServerResponse },
    asked: { pathname: string; asker: Asker },
): void {
    const { req, res } = served;
    const { pathname, asker } = asked;
    if (pathname.startsWith('/api/')) {
        res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Not Found' }));
        return;
    }
    const frames = asker.kind === 'unpaired' ? [] : ctx.guides.frameOrigins();
    serveWebApp(req, res, ctx.webDistDir, {
        pathname,
        csp: contentSecurityPolicy(frames),
        policy: asker.kind === 'unpaired' ? 'strict' : 'guides',
    });
}

function refuse(res: http.ServerResponse, route: Route, error: string): void {
    res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(route.refusal ? route.refusal(error) : { error }));
}

/** What plain http from the network answers (PAIRING-03): the landing page and Mabel's
 * certificate, and not the network switch (PAIRING-82: it is for a paired device or the PC). */
export function networkHttpRoutes(ctx: Pick<HttpContext, 'https'>): Route[] {
    return landingRoutes(ctx.https);
}

/* Plain http from the network (PAIRING-03): the landing page and Mabel's certificate;
 * anything else goes to the landing page. */
function answerNetworkHttp(
    ctx: HttpContext,
    req: http.IncomingMessage,
    res: http.ServerResponse,
    pathname: string,
): void {
    const found = findRoute(networkHttpRoutes(ctx), req.method, pathname);
    if (!found) return sendToLanding(req, res);
    /* never a paired device here (its cookie counts over TLS only), so only `anyone` passes */
    const refusal = refusalFor(found.route.who, ctx.pairing.askerOf(req));
    if (refusal !== null) return refuse(res, found.route, refusal);
    runRoute(found, req, res);
}

/* Runs a route under its own name, so a blocked event loop's line says which answer held it
 * (REPORTS-28): the table's path, never the request's. What it does after its first wait isn't timed. */
function runRoute(
    { route, rest }: NonNullable<ReturnType<typeof findRoute>>,
    req: http.IncomingMessage,
    res: http.ServerResponse,
): void {
    daemonLoop.run(`the answer to ${route.path}`, () => route.handle(req, res, rest));
}

/* A route that throws is a bug to see in the log, not a way for any LAN device to stop the
 * daemon (an uncaught throw ends the process). The client learns nothing of the error. */
function answerFailedRoute(req: http.IncomingMessage, res: http.ServerResponse, e: unknown): void {
    console.error(`[mabel] ${req.method} ${req.url} failed:`, e);
    if (res.headersSent) {
        res.destroy();
        return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
}

/* names and `~/…` folders only (DISC-05): only a paired device or the PC may read it (PAIRING-69) */
function serveDisc(ctx: HttpContext, res: http.ServerResponse): void {
    const body: DiscResponse = { disc: ctx.disc() };
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

function serveHealth(ctx: HttpContext, res: http.ServerResponse): void {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
        JSON.stringify({
            ok: true,
            activeGameId: ctx.activeGameId,
            seq: ctx.seq,
        }),
    );
}
