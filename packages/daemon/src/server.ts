import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
    ClientWsMessageSchema,
    type ClientWsMessage,
    type GameCapability,
    type GameState,
    type MapTrail,
    type ServerWsMessage,
    type SessionEvent,
    type SpotlightTarget,
} from '@gameslate/sdk';
import {
    deleteCustomPin,
    resetGamePins,
    setPinDone,
    upsertCustomPin,
    type CompletedPins,
    type CustomPins,
} from './pin-store.js';
import { PackCatalog } from './pack-views.js';
import type { PluginControl } from './plugin-control.js';
import { PlayerStore } from './player-store.js';
import { LaunchWrapperIpc, type WrapperMessage } from './ipc-server.js';
import type { KnownWrapper } from './launch-descent.js';
import { LlmProxy } from './llm-proxy.js';
import { diffGameState } from './state-diff.js';
import type { DaemonConfigFile } from './boundaries.js';
import { DaemonConfigFileSchema, wsFrameText, reportHandlerError } from './boundaries.js';
import { getPrimaryLanIp, startMdnsResponder } from './mdns.js';
import { handleHostRoutes, hostNamesFor } from './host-names.js';
import { allowedHosts, interfaceAddresses, isAllowedHost } from './host-allowlist.js';
import { NOT_PAIRED } from './install/install-routes.js';
import {
    ifNoneMatchHas,
    mimeTypeFor,
    sendFile,
    statOrNull,
    variesByEncoding,
} from './static-files.js';

export type { DaemonConfigFile } from './boundaries.js';
export type { DaemonLlmConfigFile } from './llm-proxy.js';

export interface DaemonOptions {
    port: number;
    webDistDir: string;
    localAssetsDir?: string;
    configDir: string;
    ipcSocketPath: string;
    /** Host names to answer to besides this machine's own (`GAMESLATE_ALLOWED_HOSTS`). */
    extraHosts?: readonly string[];
}

/** What the pairing token guards: every screen and request, or only the requests that change
 * the PC (installing plugins, building assets, spending the server's LLM quota). */
export type TokenScope = 'everything' | 'changes';

/** The settings screen refreshes the quota more eagerly than a chat does. */
const SETTINGS_QUOTA_MAX_AGE_MS = 60_000;
/** live-only state recomputes pack views (in the sandbox) at most this often */
const VIEWS_LIVE_MS = 500;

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

export function loadOrCreateDaemonConfig(configDir: string): {
    config: DaemonConfigFile;
    ipChangedFrom: string | null;
} {
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    const cfgPath = path.join(configDir, 'config.json');
    let cfg: DaemonConfigFile;
    if (fs.existsSync(cfgPath)) {
        cfg = DaemonConfigFileSchema.parse(JSON.parse(fs.readFileSync(cfgPath, 'utf8')));
    } else {
        cfg = { pairingToken: crypto.randomBytes(16).toString('hex') };
    }
    const currentIp = getPrimaryLanIp();
    let ipChangedFrom: string | null = null;
    if (currentIp && cfg.lastKnownIp && cfg.lastKnownIp !== currentIp) {
        ipChangedFrom = cfg.lastKnownIp;
    }
    if (currentIp) {
        cfg.lastKnownIp = currentIp;
    }
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
    return { config: cfg, ipChangedFrom };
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
        decoded = decodeURIComponent(urlPath.split('?')[0]);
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

interface AuthedClient {
    ws: WebSocket;
    /** may view: sees state and broadcasts */
    authed: boolean;
    /** presented the pairing token, so may change what other screens see and the saved pins */
    paired: boolean;
}

type ScreenMessage = Exclude<ClientWsMessage, { type: 'auth' }>;

/** Whether a screen's message changes shared state (saved pins and their notes, or the overlays
 * every screen shows), which needs the pairing token like every change over HTTP. */
export function changesSharedState(msg: ScreenMessage): boolean {
    switch (msg.type) {
        case 'resync':
            return false;
        case 'spotlight':
        case 'trail':
        case 'pin:done':
        case 'pin:resetGame':
        case 'pin:custom:upsert':
        case 'pin:custom:delete':
            return true;
    }
}

export class GameSlateDaemon {
    private readonly opts: DaemonOptions;
    private readonly pairingToken: string | null;
    private readonly tokenScope: TokenScope;
    private readonly hostname: string;
    private readonly mdnsFqdn: string;
    private readonly store: PlayerStore;
    private readonly llm: LlmProxy;

    private sessionId = crypto.randomBytes(8).toString('hex');
    private seq = 1;

    private activeGameId: string | null = null;
    private activeSchemaVersion: number | null = null;
    private activeCapabilities: GameCapability[] = [];
    private currentState: GameState | null = null;
    private unsupportedBuild: string | null = null;
    private recentEvents: SessionEvent[] = [];
    private activeSpotlight: SpotlightTarget | null = null;
    private activeTrail: MapTrail | null = null;

    private countAuthedClients(): number {
        let n = 0;
        for (const c of this.clients) {
            if (c.authed && c.ws.readyState === WebSocket.OPEN) n++;
        }
        return n;
    }

    // Discrete transition debounce state (H4: require 2 consecutive identical samples)
    private pendingDiscreteKey = '';
    private pendingDiscreteCount = 0;
    private committedInventory = new Set<string>();
    private committedObjectives: Record<string, string> = {};
    private committedLocationId: string | null = null;

    private httpServer: http.Server | null = null;
    private wss: WebSocketServer | null = null;
    private readonly ipc: LaunchWrapperIpc;
    private bridgeStateEnricher: ((gameId: string, state: GameState) => GameState) | null = null;
    private packs = new PackCatalog([], []);
    private registry: ReadonlyMap<string, string> = new Map();
    private viewsAt = 0;
    private pluginControl: PluginControl | null = null;
    private viewsTimer: NodeJS.Timeout | null = null;
    private stopMdns: (() => void) | null = null;
    private heartbeatTimer: NodeJS.Timeout | null = null;
    private clients = new Set<AuthedClient>();

    /** A running game that can't be read (or null when none): shown to the player, not hidden. */
    reportUnsupported(detail: string | null): void {
        if (detail === this.unsupportedBuild) return;
        this.unsupportedBuild = detail;
        this.broadcast({ type: 'game:unsupported', detail });
    }

    /** The game streaming now, or null. */
    activeGame(): string | null {
        return this.activeGameId;
    }

    hasIpcBridge(): boolean {
        return this.ipc.hasBridge();
    }

    /** The launch wrappers connected now, whose descendants alone may be read. */
    launchWrappers(): KnownWrapper[] {
        return this.ipc.wrappers();
    }

    hasUnintroducedWrapper(): boolean {
        return this.ipc.hasUnintroduced();
    }

    /** The cog's plugin switches and extraction jobs (/api/plugins, /api/jobs). */
    setPluginControl(control: PluginControl): void {
        this.pluginControl = control;
    }

    /** Tells every screen to reload a game's local assets (an extraction job wrote new ones). */
    announceAssetsUpdated(gameId: string): void {
        this.broadcast({ type: 'assets:updated', gameId });
    }

    /** The loaded plugins' packs: served to the web app, and their views run over the live state. */
    /** Where each game's registry data is: its plugin's `registry/` folder (plugin-loader.ts). */
    setRegistry(registry: ReadonlyMap<string, string>): void {
        this.registry = registry;
    }

    setPacks(packs: PackCatalog): void {
        this.packs = packs;
    }

    setBridgeStateEnricher(fn: ((gameId: string, state: GameState) => GameState) | null): void {
        this.bridgeStateEnricher = fn;
    }

    constructor(
        opts: DaemonOptions,
        pairingToken: string | null = null,
        tokenScope: TokenScope = 'everything',
    ) {
        this.opts = opts;
        this.pairingToken =
            pairingToken && pairingToken.trim().length > 0 ? pairingToken.trim() : null;
        this.tokenScope = tokenScope;
        this.hostname = os
            .hostname()
            .replace(/[^a-zA-Z0-9-]/g, '-')
            .toLowerCase();
        this.mdnsFqdn = `gameslate-${this.hostname}.local`;
        this.store = new PlayerStore(opts.configDir);
        this.llm = new LlmProxy(path.join(opts.configDir, 'llm.json'));
        this.ipc = new LaunchWrapperIpc(opts.ipcSocketPath, {
            onMessage: msg => this.handleIpcMessage(msg),
            onGameGone: gameId => this.ingestGameStopped(gameId),
        });
    }

    getPairingUrls(): { mdnsUrl: string; lanUrl: string | null } {
        const ip = getPrimaryLanIp();
        const suffix = this.pairingToken ? `#token=${this.pairingToken}` : '';
        return {
            mdnsUrl: `http://${this.mdnsFqdn}:${this.opts.port}/${suffix}`,
            lanUrl: ip ? `http://${ip}:${this.opts.port}/${suffix}` : null,
        };
    }

    async start(): Promise<void> {
        // HTTP server (fixed port :4310 — never auto-increment on EADDRINUSE per C2)
        this.httpServer = http.createServer((req, res) => this.handleHttp(req, res));

        this.wss = new WebSocketServer({ noServer: true });
        this.httpServer.on('upgrade', (req, socket, head) => {
            const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
            if (url.pathname !== '/ws') {
                socket.destroy();
                return;
            }
            if (!this.allowsHost(req)) {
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
            this.wss!.handleUpgrade(req, socket, head, ws => {
                this.handleWsConnection(ws);
            });
        });

        await new Promise<void>((resolve, reject) => {
            this.httpServer!.once('error', reject);
            this.httpServer!.listen(this.opts.port, '0.0.0.0', () => resolve());
        });

        /* The Unix socket `gameslate run` launch wrappers stream over (C5). */
        if (process.platform !== 'win32') await this.ipc.start();

        this.stopMdns = startMdnsResponder(this.mdnsFqdn, getPrimaryLanIp);

        // 2s app-level heartbeat (H7)
        this.heartbeatTimer = setInterval(() => {
            this.broadcast({
                type: 'heartbeat',
                sessionId: this.sessionId,
                seq: this.seq,
                timestamp: Date.now(),
                connectedClients: this.countAuthedClients(),
            });
        }, 2000);
    }

    async stop(): Promise<void> {
        if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
        if (this.viewsTimer) clearTimeout(this.viewsTimer);
        this.broadcast({ type: 'daemon:shutdown', timestamp: Date.now() });
        for (const c of this.clients) {
            try {
                c.ws.close();
            } catch {
                /* Shutting down: a socket that is already closed needs nothing more. */
            }
        }
        this.clients.clear();
        if (this.stopMdns) this.stopMdns();
        await this.ipc.stop();
        if (this.httpServer) {
            this.httpServer.closeAllConnections?.();
            await new Promise<void>(r => this.httpServer!.close(() => r()));
        }
    }

    /**
     * Ingests a newly polled state sample (either from `gameslate run` IPC or direct reader).
     */
    ingestGameState(
        gameId: string,
        stateSchemaVersion: number,
        capabilities: GameCapability[],
        nextState: GameState,
    ): void {
        const now = Date.now();
        const isNewGame = this.activeGameId !== gameId || this.currentState === null;
        const isNewLocation = !isNewGame && this.currentState!.locationId !== nextState.locationId;

        /* Memory reads can tear: discrete progress must match on 2 consecutive samples (H4). */
        const discreteSig = JSON.stringify({
            inv: nextState.inventory,
            obj: nextState.objectives,
            objProg: nextState.objectiveProgress,
            flags: nextState.flags,
            flagSets: nextState.flagSets,
        });
        if (discreteSig === this.pendingDiscreteKey) {
            this.pendingDiscreteCount++;
        } else {
            this.pendingDiscreteKey = discreteSig;
            this.pendingDiscreteCount = 1;
        }

        const stabilizedState: GameState =
            !isNewGame && !isNewLocation && this.pendingDiscreteCount < 2 && this.currentState
                ? {
                      ...nextState,
                      inventory: this.currentState.inventory,
                      objectives: this.currentState.objectives,
                      objectiveProgress: this.currentState.objectiveProgress,
                      flags: this.currentState.flags,
                      flagSets: this.currentState.flagSets,
                  }
                : nextState;

        if (isNewGame || isNewLocation) {
            this.enterLocation(
                { gameId, stateSchemaVersion, capabilities, isNewGame, now },
                stabilizedState,
            );
            return;
        }
        this.emitDiscreteEvents(gameId, stabilizedState, now);

        const { patch, discrete, live } = diffGameState(this.currentState!, stabilizedState);
        if (!discrete && !live) return;

        const baseSeq = this.seq;
        this.seq++;
        this.currentState = stabilizedState;
        this.store.recordSession(gameId, stabilizedState, discrete);

        this.broadcast(
            {
                type: 'state:patch',
                sessionId: this.sessionId,
                seq: this.seq,
                baseSeq,
                timestamp: now,
                gameId,
                patch,
            },
            !discrete, // live-only frames can drop on backpressure; a gap triggers a resync (H7)
        );
        this.broadcastChangedViews(gameId, stabilizedState, discrete);
    }

    /*
     * Views run in the plugin's sandbox, so they're recomputed at once only for a discrete change
     * (location, items, objectives, flags). Live changes (movement, health, timers) recompute
     * them at most every VIEWS_LIVE_MS, always finishing with the latest state.
     */
    private broadcastChangedViews(gameId: string, state: GameState, discrete = true): void {
        const wait = VIEWS_LIVE_MS - (Date.now() - this.viewsAt);
        if (discrete || wait <= 0) {
            this.sendChangedViews(gameId, state);
            return;
        }
        this.viewsTimer ??= setTimeout(() => {
            this.viewsTimer = null;
            if (this.activeGameId === gameId && this.currentState) {
                this.sendChangedViews(gameId, this.currentState);
            }
        }, wait);
    }

    private sendChangedViews(gameId: string, state: GameState): void {
        if (this.viewsTimer) clearTimeout(this.viewsTimer);
        this.viewsTimer = null;
        this.viewsAt = Date.now();
        const views = this.packs.changedViewsMessage(gameId, state);
        if (views) this.broadcast(views);
    }

    /** The current views for one client (it may have missed earlier ones). */
    private sendViews(ws: WebSocket, gameId: string, state: GameState): void {
        const views = this.packs.viewsMessage(gameId, state);
        if (views) this.sendTo(ws, views);
    }

    /** A new game or location: reset per-stage UI, send the full state, log the stage. */
    private enterLocation(
        entry: {
            gameId: string;
            stateSchemaVersion: number;
            capabilities: GameCapability[];
            isNewGame: boolean;
            now: number;
        },
        stabilizedState: GameState,
    ): void {
        const { gameId, stateSchemaVersion, capabilities, isNewGame, now } = entry;
        if (isNewGame) {
            this.recentEvents = [];
            this.activeSpotlight = null;
            this.activeTrail = null;
        } else {
            if (this.activeSpotlight) {
                this.activeSpotlight = null;
                this.broadcast({
                    type: 'ui:spotlight',
                    timestamp: now,
                    target: null,
                });
            }
            if (this.activeTrail) {
                this.activeTrail = null;
                this.broadcast({
                    type: 'ui:trail',
                    timestamp: now,
                    trail: null,
                });
            }
        }
        this.activeGameId = gameId;
        this.activeSchemaVersion = stateSchemaVersion;
        this.activeCapabilities = capabilities;
        this.currentState = stabilizedState;
        this.unsupportedBuild = null;
        this.store.recordSession(gameId, stabilizedState, true);

        this.committedLocationId = stabilizedState.locationId;
        this.committedInventory = new Set(stabilizedState.inventory);
        this.committedObjectives = { ...stabilizedState.objectives };

        this.seq++;
        this.broadcast({
            type: 'state:full',
            sessionId: this.sessionId,
            seq: this.seq,
            timestamp: now,
            gameId,
            stateSchemaVersion,
            capabilities,
            state: stabilizedState,
        });
        this.broadcastChangedViews(gameId, stabilizedState);

        this.emitSessionEvent({
            id: crypto.randomBytes(6).toString('hex'),
            timestamp: now,
            gameId,
            kind: 'stage_entered',
            key: stabilizedState.locationId,
        });
    }

    /** Session events for items gained and objectives finished since the last committed sample. */
    private emitDiscreteEvents(gameId: string, stabilizedState: GameState, now: number): void {
        for (const item of stabilizedState.inventory) {
            if (!this.committedInventory.has(item)) {
                this.committedInventory.add(item);
                this.emitSessionEvent({
                    id: crypto.randomBytes(6).toString('hex'),
                    timestamp: now,
                    gameId,
                    kind: 'item_gained',
                    key: item,
                });
            }
        }
        for (const [objKey, status] of Object.entries(stabilizedState.objectives)) {
            if (this.committedObjectives[objKey] !== status) {
                this.committedObjectives[objKey] = status;
                if (status === 'complete' || status === 'failed') {
                    this.emitSessionEvent({
                        id: crypto.randomBytes(6).toString('hex'),
                        timestamp: now,
                        gameId,
                        kind: status === 'complete' ? 'objective_completed' : 'objective_failed',
                        key: objKey,
                    });
                }
            }
        }
    }

    ingestGameStopped(gameId: string): void {
        if (this.activeGameId !== gameId) return;
        if (this.currentState) {
            this.store.recordSession(gameId, this.currentState, true);
        }
        this.activeGameId = null;
        this.currentState = null;
        this.activeSpotlight = null;
        this.activeTrail = null;
        this.seq++;
        this.broadcast({
            type: 'game:stopped',
            sessionId: this.sessionId,
            seq: this.seq,
            timestamp: Date.now(),
            gameId,
        });
    }

    private emitSessionEvent(event: SessionEvent): void {
        this.recentEvents.push(event);
        if (this.recentEvents.length > 60) {
            this.recentEvents.splice(0, this.recentEvents.length - 60);
        }
        this.seq++;
        this.broadcast({
            type: 'event',
            sessionId: this.sessionId,
            seq: this.seq,
            event,
        });
    }

    /** Whether the request names this machine (see host-allowlist.ts). */
    private allowsHost(req: http.IncomingMessage): boolean {
        const hosts = allowedHosts(
            [this.hostname, `${this.hostname}.local`, this.mdnsFqdn],
            interfaceAddresses(),
            this.opts.extraHosts ?? [],
        );
        return isAllowedHost(req.headers.host, hosts);
    }

    /** May this request read what the token guards? (Only changes, in the `changes` scope.) */
    private allowsView(req: http.IncomingMessage): boolean {
        return this.tokenScope === 'changes'
            ? this.sameOrigin(req)
            : this.sameOrigin(req) && this.hasToken(req);
    }

    /** May this request change the PC? Always needs the token: none configured, none allowed. */
    private allowsChange(req: http.IncomingMessage): boolean {
        return this.pairingToken !== null && this.sameOrigin(req) && this.hasToken(req);
    }

    private sameOrigin(req: http.IncomingMessage): boolean {
        const origin = req.headers.origin;
        const hostHeader = req.headers.host;
        if (origin && hostHeader) {
            try {
                if (new URL(origin).host !== hostHeader) return false;
            } catch {
                return false;
            }
        }
        return true;
    }

    /** True when no token is configured, else whether the request carries it. */
    private hasToken(req: http.IncomingMessage): boolean {
        if (!this.pairingToken) return true;
        return this.tokenMatches(String(req.headers['x-gameslate-token'] ?? ''));
    }

    /** Constant-time comparison with the pairing token; false when none is configured. */
    private tokenMatches(provided: string | undefined): boolean {
        if (!this.pairingToken) return false;
        const expected = Buffer.from(this.pairingToken, 'utf8');
        const actual = Buffer.from(provided ?? '', 'utf8');
        return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    }

    /** Packs and the cog's plugin and job routes; false when the path is none of them. */
    private handlePluginApi(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        pathname: string,
    ): boolean {
        if (pathname.startsWith('/api/packs/') && req.method === 'GET') {
            this.servePack(res, decodeURIComponent(pathname.slice('/api/packs/'.length)));
            return true;
        }
        const authorized = () => this.allowsChange(req);
        return this.pluginControl?.handle(req, res, pathname, authorized) ?? false;
    }

    private handleHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        if (!this.allowsHost(req)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(
                "GameSlate answers only to this machine's own names and addresses. " +
                    'Add another name to GAMESLATE_ALLOWED_HOSTS.',
            );
            return;
        }
        const rawUrl = req.url ?? '/';
        const pathname = rawUrl.split('?')[0] ?? '/';
        if (this.handlePluginApi(req, res, pathname)) return;
        if (handleHostRoutes(req, res, pathname, hostNamesFor(this.hostname, this.mdnsFqdn)))
            return;
        if (rawUrl === '/healthz') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify({
                    ok: true,
                    activeGameId: this.activeGameId,
                    seq: this.seq,
                    serverLlm: this.llm.getServerLlmStatus(),
                }),
            );
        } else if (pathname === '/api/llm/quota' && req.method === 'GET') {
            void this.serveQuota(req, res);
        } else if (pathname === '/api/llm/stream' && req.method === 'POST') {
            if (this.allowsChange(req)) void this.llm.handleStream(req, res);
            else {
                res.writeHead(403, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Forbidden' }));
            }
        } else if (pathname.startsWith('/local-assets/') && this.opts.localAssetsDir) {
            this.serveLocalAsset(
                req,
                res,
                this.opts.localAssetsDir,
                pathname.slice('/local-assets/'.length),
            );
        } else if (rawUrl.startsWith('/registry/')) {
            /* each game's map data, from the plugin that carries it (H11) */
            this.serveFile(
                req,
                res,
                registryFile(this.registry, rawUrl.slice('/registry/'.length)),
                {
                    'Cache-Control': 'no-cache',
                },
            );
        } else {
            this.serveWebApp(req, res, pathname);
        }
    }

    private async serveQuota(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        if (!this.allowsView(req)) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Forbidden' }));
            return;
        }
        await this.llm.refreshQuotaIfOlderThan(SETTINGS_QUOTA_MAX_AGE_MS);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, serverLlm: this.llm.getServerLlmStatus() }));
    }

    /** A file under a served root, or 404 when it isn't one (safeStaticFile refuses traversal). */
    private serveFile(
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
    private serveLocalAsset(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        root: string,
        rel: string,
    ): void {
        const file = safeStaticFile(root, rel);
        if (!file) {
            this.serveFile(req, res, null, {});
            return;
        }
        const st = statOrNull(file);
        if (!st) {
            this.serveFile(req, res, null, {});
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
        this.serveFile(req, res, file, { 'Cache-Control': 'no-cache', ETag: etag });
    }

    /* The hash-routed SPA serves index.html only at `/`; unknown paths 404. Built assets are
     * content-hashed, so they cache forever; the HTML never does and carries the CSP. */
    private serveWebApp(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        pathname: string,
    ): void {
        const isIndex = pathname === '/' || pathname === '/index.html';
        const file = safeStaticFile(this.opts.webDistDir, isIndex ? 'index.html' : pathname);
        const isHtml = file !== null && path.extname(file).toLowerCase() === '.html';
        this.serveFile(
            req,
            res,
            file,
            isHtml
                ? { 'Cache-Control': 'no-cache', 'Content-Security-Policy': STRICT_CSP }
                : { 'Cache-Control': 'public, max-age=31536000, immutable' },
        );
    }

    /** A game's pack data; 404 for a game no loaded plugin covers. */
    private servePack(res: http.ServerResponse, gameId: string): void {
        const data = this.packs.findData(gameId);
        res.writeHead(data ? 200 : 404, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache',
        });
        res.end(JSON.stringify(data ?? { error: `No plugin provides ${gameId}` }));
    }

    private sendWelcomeToClient(ws: WebSocket): void {
        const authedCount = this.countAuthedClients();
        this.sendTo(ws, {
            type: 'hello',
            protocolVersion: 1,
            sessionId: this.sessionId,
            seq: this.seq,
            hostname: this.hostname,
            activeGameId: this.activeGameId,
            stateSchemaVersion: this.activeSchemaVersion,
            unsupportedBuild: this.unsupportedBuild,
            connectedClients: authedCount,
            recentEvents: this.recentEvents,
            activeSpotlight: this.activeSpotlight,
            activeTrail: this.activeTrail,
            completedPins: this.store.completedPins,
            customPins: this.store.customPins,
            serverLlm: this.llm.getServerLlmStatus(),
            lastSession:
                !this.activeGameId && this.store.lastSession
                    ? {
                          gameId: this.store.lastSession.gameId,
                          state: this.store.lastSession.state,
                      }
                    : null,
        });
        if (this.activeGameId && this.currentState && this.activeSchemaVersion !== null) {
            this.sendTo(ws, {
                type: 'state:full',
                sessionId: this.sessionId,
                seq: this.seq,
                timestamp: Date.now(),
                gameId: this.activeGameId,
                stateSchemaVersion: this.activeSchemaVersion,
                capabilities: this.activeCapabilities,
                state: this.currentState,
            });
            this.sendViews(ws, this.activeGameId, this.currentState);
        } else if (!this.activeGameId && this.store.lastSession) {
            this.sendViews(ws, this.store.lastSession.gameId, this.store.lastSession.state);
        }
        if (authedCount > 1) {
            this.broadcast({
                type: 'heartbeat',
                sessionId: this.sessionId,
                seq: this.seq,
                timestamp: Date.now(),
                connectedClients: authedCount,
            });
        }
    }

    /** Constant-time token check; a wrong token closes the socket. */
    private authenticate(
        client: AuthedClient,
        token: string | undefined,
        authTimeout: NodeJS.Timeout | null,
    ): void {
        if (!this.tokenMatches(token)) {
            this.sendTo(client.ws, {
                type: 'error',
                code: 'unauthorized',
                message: 'Invalid pairing token.',
            });
            client.ws.close();
            return;
        }
        if (authTimeout) clearTimeout(authTimeout);
        if (client.authed) return;
        client.authed = true;
        client.paired = true;
        this.sendWelcomeToClient(client.ws);
    }

    /** A screen allowed to view presents the token so it may also change things; a wrong or
     * stale one leaves it viewing (its changes are refused, saying how to pair). */
    private pairViewer(client: AuthedClient, token: string | undefined): void {
        client.paired = this.tokenMatches(token);
    }

    /** Refuses an unpaired screen's change and puts back the state it already changed locally. */
    private refuseChange(ws: WebSocket, msg: ScreenMessage): void {
        this.sendTo(ws, { type: 'error', code: 'not_paired', message: NOT_PAIRED });
        const now = Date.now();
        if (msg.type === 'spotlight') {
            this.sendTo(ws, { type: 'ui:spotlight', timestamp: now, target: this.activeSpotlight });
            return;
        }
        if (msg.type === 'trail') {
            this.sendTo(ws, { type: 'ui:trail', timestamp: now, trail: this.activeTrail });
            return;
        }
        const { completedPins, customPins } = this.store;
        this.sendTo(ws, { type: 'ui:completedPins', timestamp: now, completedPins });
        this.sendTo(ws, { type: 'ui:customPins', timestamp: now, customPins });
    }

    /** Messages from an authenticated screen. */
    private handleClientMessage(ws: WebSocket, msg: ScreenMessage): void {
        switch (msg.type) {
            case 'resync':
                this.sendFullState(ws);
                return;
            case 'spotlight':
                this.activeSpotlight =
                    msg.clear || (!msg.objectiveId && !msg.landmarkId)
                        ? null
                        : {
                              objectiveId: msg.objectiveId,
                              landmarkId: msg.landmarkId,
                              label: msg.label,
                          };
                this.broadcast({
                    type: 'ui:spotlight',
                    timestamp: Date.now(),
                    target: this.activeSpotlight,
                });
                return;
            case 'trail':
                this.activeTrail = msg.trail && msg.trail.waypoints.length > 0 ? msg.trail : null;
                this.broadcast({
                    type: 'ui:trail',
                    timestamp: Date.now(),
                    trail: this.activeTrail,
                });
                return;
            case 'pin:done':
                this.commitCompletedPins(
                    setPinDone(this.store.completedPins, msg.gameId, msg.pinKey, msg.done),
                );
                return;
            case 'pin:resetGame':
                this.commitCompletedPins(resetGamePins(this.store.completedPins, msg.gameId));
                return;
            case 'pin:custom:upsert':
                this.commitCustomPins(upsertCustomPin(this.store.customPins, msg.gameId, msg.pin));
                return;
            case 'pin:custom:delete': {
                const result = deleteCustomPin(
                    { custom: this.store.customPins, completed: this.store.completedPins },
                    msg.gameId,
                    msg.pinId,
                );
                if (!result) return;
                this.commitCustomPins(result.custom);
                this.commitCompletedPins(result.completed);
                return;
            }
        }
    }

    private sendFullState(ws: WebSocket): void {
        if (!this.activeGameId || !this.currentState || this.activeSchemaVersion === null) return;
        this.sendTo(ws, {
            type: 'state:full',
            sessionId: this.sessionId,
            seq: this.seq,
            timestamp: Date.now(),
            gameId: this.activeGameId,
            stateSchemaVersion: this.activeSchemaVersion,
            capabilities: this.activeCapabilities,
            state: this.currentState,
        });
        this.sendViews(ws, this.activeGameId, this.currentState);
    }

    /** Saves and shares new done marks; null means the request changed nothing. */
    private commitCompletedPins(next: CompletedPins | null): void {
        if (!next) return;
        this.store.setCompletedPins(next);
        this.broadcast({ type: 'ui:completedPins', timestamp: Date.now(), completedPins: next });
    }

    private commitCustomPins(next: CustomPins | null): void {
        if (!next) return;
        this.store.setCustomPins(next);
        this.broadcast({ type: 'ui:customPins', timestamp: Date.now(), customPins: next });
    }

    private handleWsConnection(ws: WebSocket): void {
        const isTokenRequired = this.pairingToken !== null && this.tokenScope === 'everything';
        const client: AuthedClient = { ws, authed: !isTokenRequired, paired: false };
        this.clients.add(client);

        // Zero-token LAN mode (same-origin checked at HTTP upgrade): welcome immediately!
        if (!isTokenRequired) {
            this.sendWelcomeToClient(ws);
        }

        const authTimeout = isTokenRequired
            ? setTimeout(() => {
                  if (!client.authed) {
                      this.sendTo(ws, {
                          type: 'error',
                          code: 'unauthorized',
                          message: 'Pairing token required.',
                      });
                      ws.close();
                  }
              }, 5000)
            : null;

        ws.on('message', raw => {
            try {
                const parsed = ClientWsMessageSchema.safeParse(JSON.parse(wsFrameText(raw)));
                if (!parsed.success) return;
                const msg = parsed.data;
                if (msg.type === 'auth') {
                    if (isTokenRequired) this.authenticate(client, msg.token, authTimeout);
                    else this.pairViewer(client, msg.token);
                } else if (!client.authed) {
                    return;
                } else if (changesSharedState(msg) && !client.paired) {
                    this.refuseChange(ws, msg);
                } else {
                    this.handleClientMessage(ws, msg);
                }
            } catch (e) {
                reportHandlerError('WebSocket message', e);
            }
        });

        ws.on('close', () => {
            if (authTimeout) clearTimeout(authTimeout);
            const wasAuthed = client.authed;
            this.clients.delete(client);
            if (wasAuthed && this.clients.size > 0) {
                this.broadcast({
                    type: 'heartbeat',
                    sessionId: this.sessionId,
                    seq: this.seq,
                    timestamp: Date.now(),
                    connectedClients: this.countAuthedClients(),
                });
            }
        });
    }

    /** One launch-wrapper message (already validated by the IPC server). */
    private handleIpcMessage(msg: WrapperMessage): void {
        if (msg.type === 'bridge:state') {
            const state = this.bridgeStateEnricher
                ? this.bridgeStateEnricher(msg.gameId, msg.state)
                : msg.state;
            this.ingestGameState(
                msg.gameId,
                msg.stateSchemaVersion ?? 1,
                msg.capabilities ?? ['location'],
                state,
            );
        } else if (msg.type === 'bridge:unsupported') {
            this.reportUnsupported(msg.detail);
        } else {
            this.ingestGameStopped(msg.gameId);
        }
    }

    private sendTo(ws: WebSocket, msg: ServerWsMessage): void {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(msg));
        }
    }

    private broadcast(msg: ServerWsMessage, droppablePositionFrame = false): void {
        const encoded = JSON.stringify(msg);
        for (const c of this.clients) {
            if (!c.authed || c.ws.readyState !== WebSocket.OPEN) continue;
            // Backpressure coalescing on slow Wi-Fi clients (H7)
            if (droppablePositionFrame && c.ws.bufferedAmount > 32768) {
                continue;
            }
            c.ws.send(encoded);
        }
    }
}
