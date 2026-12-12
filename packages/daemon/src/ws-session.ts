import { WebSocket } from 'ws';
import {
    ClientWsMessageSchema,
    type ClientWsMessage,
    type GameState,
    type ServerWsMessage,
} from '@gameslate/sdk';
import { tokenMatches, type AccessPolicy } from './access.js';
import { wsFrameText, reportHandlerError } from './boundaries.js';
import { NOT_PAIRED } from './install/install-routes.js';
import type { LiveSession } from './live-session.js';
import type { PackCatalog } from './pack-views.js';
import {
    deleteCustomPin,
    resetGamePins,
    setPinDone,
    upsertCustomPin,
    type CompletedPins,
    type CustomPins,
} from './pin-store.js';
import { usableLastSession, type PlayerStore } from './player-store.js';

export interface AuthedClient {
    ws: WebSocket;
    /** may view: sees state and broadcasts */
    authed: boolean;
    /** presented the pairing token, so may change what other screens see and the saved pins */
    paired: boolean;
}

export type ScreenMessage = Exclude<ClientWsMessage, { type: 'auth' }>;

/** What a screen's session reads and changes: the daemon's own live record and stores. */
export interface WsHost {
    live: LiveSession;
    clients: Set<AuthedClient>;
    policy: AccessPolicy;
    store: PlayerStore;
    /** Read at use, since the plugins' packs are swapped in while the daemon runs. */
    packs(): PackCatalog;
    broadcast(msg: ServerWsMessage): void;
}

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

export function sendTo(ws: WebSocket, msg: ServerWsMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
    }
}

export function broadcastTo(
    clients: ReadonlySet<AuthedClient>,
    msg: ServerWsMessage,
    droppablePositionFrame: boolean,
): void {
    const encoded = JSON.stringify(msg);
    for (const c of clients) {
        if (!c.authed || c.ws.readyState !== WebSocket.OPEN) continue;
        // Backpressure coalescing on slow Wi-Fi clients (H7)
        if (droppablePositionFrame && c.ws.bufferedAmount > 32768) {
            continue;
        }
        c.ws.send(encoded);
    }
}

export function countAuthedClients(clients: ReadonlySet<AuthedClient>): number {
    let n = 0;
    for (const c of clients) {
        if (c.authed && c.ws.readyState === WebSocket.OPEN) n++;
    }
    return n;
}

/** The current views for one client (it may have missed earlier ones). */
function sendViews(packs: PackCatalog, ws: WebSocket, gameId: string, state: GameState): void {
    const views = packs.viewsMessage(gameId, state);
    if (views) sendTo(ws, views);
}

function heartbeat(live: LiveSession, connectedClients: number): ServerWsMessage {
    return {
        type: 'heartbeat',
        sessionId: live.sessionId,
        seq: live.seq,
        timestamp: Date.now(),
        connectedClients,
    };
}

function sendWelcomeToClient(host: WsHost, ws: WebSocket): void {
    const { live, store } = host;
    const authedCount = countAuthedClients(host.clients);
    const lastSession = live.activeGameId
        ? null
        : usableLastSession(store.lastSession, host.packs());
    sendTo(ws, {
        type: 'hello',
        protocolVersion: 1,
        sessionId: live.sessionId,
        seq: live.seq,
        hostname: host.policy.hostname,
        activeGameId: live.activeGameId,
        stateSchemaVersion: live.activeSchemaVersion,
        unsupportedBuild: live.unsupportedBuild,
        connectedClients: authedCount,
        recentEvents: live.recentEvents,
        activeSpotlight: live.activeSpotlight,
        activeTrail: live.activeTrail,
        completedPins: store.completedPins,
        customPins: store.customPins,
        lastSession: lastSession ? { gameId: lastSession.gameId, state: lastSession.state } : null,
    });
    if (live.activeGameId && live.currentState && live.activeSchemaVersion !== null) {
        sendFullState(host, ws);
    } else if (lastSession) {
        sendViews(host.packs(), ws, lastSession.gameId, lastSession.state);
    }
    if (authedCount > 1) host.broadcast(heartbeat(live, authedCount));
}

/** Constant-time token check; a wrong token closes the socket. */
function authenticate(
    host: WsHost,
    client: AuthedClient,
    token: string | undefined,
    authTimeout: NodeJS.Timeout | null,
): void {
    if (!tokenMatches(host.policy.pairingToken, token)) {
        sendTo(client.ws, {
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
    sendWelcomeToClient(host, client.ws);
}

/** A screen allowed to view presents the token so it may also change things; a wrong or
 * stale one leaves it viewing (its changes are refused, saying how to pair). */
function pairViewer(policy: AccessPolicy, client: AuthedClient, token: string | undefined): void {
    client.paired = tokenMatches(policy.pairingToken, token);
}

/** Refuses an unpaired screen's change and puts back the state it already changed locally. */
function refuseChange(host: WsHost, ws: WebSocket, msg: ScreenMessage): void {
    sendTo(ws, { type: 'error', code: 'not_paired', message: NOT_PAIRED });
    const now = Date.now();
    if (msg.type === 'spotlight') {
        sendTo(ws, { type: 'ui:spotlight', timestamp: now, target: host.live.activeSpotlight });
        return;
    }
    if (msg.type === 'trail') {
        sendTo(ws, { type: 'ui:trail', timestamp: now, trail: host.live.activeTrail });
        return;
    }
    const { completedPins, customPins } = host.store;
    sendTo(ws, { type: 'ui:completedPins', timestamp: now, completedPins });
    sendTo(ws, { type: 'ui:customPins', timestamp: now, customPins });
}

/** Messages from an authenticated screen. */
function handleClientMessage(host: WsHost, ws: WebSocket, msg: ScreenMessage): void {
    const { live, store } = host;
    switch (msg.type) {
        case 'resync':
            sendFullState(host, ws);
            return;
        case 'spotlight':
            live.activeSpotlight =
                msg.clear || (!msg.objectiveId && !msg.landmarkId)
                    ? null
                    : {
                          objectiveId: msg.objectiveId,
                          landmarkId: msg.landmarkId,
                          label: msg.label,
                      };
            host.broadcast({
                type: 'ui:spotlight',
                timestamp: Date.now(),
                target: live.activeSpotlight,
            });
            return;
        case 'trail':
            live.activeTrail = msg.trail && msg.trail.waypoints.length > 0 ? msg.trail : null;
            host.broadcast({ type: 'ui:trail', timestamp: Date.now(), trail: live.activeTrail });
            return;
        case 'pin:done':
            commitCompletedPins(
                host,
                setPinDone(store.completedPins, msg.gameId, msg.pinKey, msg.done),
            );
            return;
        case 'pin:resetGame':
            commitCompletedPins(host, resetGamePins(store.completedPins, msg.gameId));
            return;
        case 'pin:custom:upsert':
            commitCustomPins(host, upsertCustomPin(store.customPins, msg.gameId, msg.pin));
            return;
        case 'pin:custom:delete': {
            const result = deleteCustomPin(
                { custom: store.customPins, completed: store.completedPins },
                msg.gameId,
                msg.pinId,
            );
            if (!result) return;
            commitCustomPins(host, result.custom);
            commitCompletedPins(host, result.completed);
            return;
        }
    }
}

function sendFullState(host: WsHost, ws: WebSocket): void {
    const { live } = host;
    if (!live.activeGameId || !live.currentState || live.activeSchemaVersion === null) return;
    sendTo(ws, {
        type: 'state:full',
        sessionId: live.sessionId,
        seq: live.seq,
        timestamp: Date.now(),
        gameId: live.activeGameId,
        stateSchemaVersion: live.activeSchemaVersion,
        capabilities: live.activeCapabilities,
        state: live.currentState,
    });
    sendViews(host.packs(), ws, live.activeGameId, live.currentState);
}

/** Saves and shares new done marks; null means the request changed nothing. */
function commitCompletedPins(host: WsHost, next: CompletedPins | null): void {
    if (!next) return;
    host.store.setCompletedPins(next);
    host.broadcast({ type: 'ui:completedPins', timestamp: Date.now(), completedPins: next });
}

function commitCustomPins(host: WsHost, next: CustomPins | null): void {
    if (!next) return;
    host.store.setCustomPins(next);
    host.broadcast({ type: 'ui:customPins', timestamp: Date.now(), customPins: next });
}

/** One screen's socket, from its welcome (or its 5 s to present the token) to its close. */
export function handleWsConnection(host: WsHost, ws: WebSocket): void {
    const { policy, clients } = host;
    const isTokenRequired = policy.pairingToken !== null && policy.tokenScope === 'everything';
    const client: AuthedClient = { ws, authed: !isTokenRequired, paired: false };
    clients.add(client);

    // Zero-token LAN mode (same-origin checked at HTTP upgrade): welcome immediately!
    if (!isTokenRequired) {
        sendWelcomeToClient(host, ws);
    }

    const authTimeout = isTokenRequired
        ? setTimeout(() => {
              if (!client.authed) {
                  sendTo(ws, {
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
                if (isTokenRequired) authenticate(host, client, msg.token, authTimeout);
                else pairViewer(policy, client, msg.token);
            } else if (!client.authed) {
                return;
            } else if (changesSharedState(msg) && !client.paired) {
                refuseChange(host, ws, msg);
            } else {
                handleClientMessage(host, ws, msg);
            }
        } catch (e) {
            reportHandlerError('WebSocket message', e);
        }
    });

    /* ws closes the screen itself (1009 for a frame over maxPayload, 1002 for a bad frame) and
     * then emits the error: with no listener it would be thrown and stop the daemon. */
    ws.on('error', e => reportHandlerError('WebSocket', e));

    ws.on('close', () => {
        if (authTimeout) clearTimeout(authTimeout);
        const wasAuthed = client.authed;
        clients.delete(client);
        if (wasAuthed && clients.size > 0) {
            host.broadcast(heartbeat(host.live, countAuthedClients(clients)));
        }
    });
}
