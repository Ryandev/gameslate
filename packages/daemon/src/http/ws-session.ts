import createDebug from 'debug';
import { WebSocket } from 'ws';
import {
    ClientWsMessageSchema,
    type ClientWsMessage,
    type GameState,
    type ReadingStopped,
    type ServerWsMessage,
} from '@mabelguide/sdk';
import type { AccessPolicy } from '../network/access.js';
import { wsFrameText, reportHandlerError } from '../config/boundaries.js';
import type { LiveSession } from '../live-session.js';
import type { PackCatalog } from '../pack/pack-views.js';
import {
    deleteCustomPin,
    resetGamePins,
    PIN_LIMITS,
    setPinDoneWithin,
    UNPAIRED_PIN_LIMITS,
    upsertCustomPin,
    type CompletedPins,
    type CustomPins,
} from '../player/pin-store.js';
import { usableLastSession, type PlayerStore } from '../player/player-store.js';
import { refusalFor, type Asker } from '../pairing/pairing.js';
import type { Who } from './routes.js';
import { monotonicMs, wallClockMs } from '@mabelguide/sources';
import {
    CAUGHT_UP_BYTES,
    MAX_BUFFERED_BYTES,
    MessageBudget,
    isCutOff,
    startOverTheLine,
    type OverTheLine,
    type SocketCounts,
} from './ws-limits.js';
import type { ConsentDesk, ConsentScreen } from '../attach/consent-desk.js';

const debug = createDebug('mabel:ws');

/** WebSocket close code 1008: the screen broke a rule of the server's (RFC 6455 §7.4.1). */
const CLOSE_POLICY = 1008;

export type ScreenMessage = Exclude<ClientWsMessage, { type: 'auth' }>;

/**
 * Who may send each message (PAIRING-16), as a route's `who`: every type is listed, so a new one
 * is never open by default. Each is for a paired device or the PC: an unpaired device is refused
 * at the upgrade (PAIRING-69), so this is the second check. An old app's `auth` is ignored
 * before this (PAIRING-23).
 */
export const WS_MESSAGE_WHO: Readonly<Record<ScreenMessage['type'], Who>> = {
    resync: 'paired',
    spotlight: 'paired',
    trail: 'paired',
    'pin:done': 'paired',
    'pin:resetGame': 'paired',
    'pin:custom:upsert': 'paired',
    'pin:custom:delete': 'paired',
};

/** What a screen's session reads and changes: the daemon's own live record and stores. */
export interface WsHost {
    live: LiveSession;
    /** the game whose reading stopped, with what is left until its next try (REPORTS-61) */
    readingStopped(): ReadingStopped | null;
    clients: Set<WebSocket>;
    policy: AccessPolicy;
    store: PlayerStore;
    /** Read at use, since the plugins' packs are swapped in while the daemon runs. */
    packs(): PackCatalog;
    broadcast(msg: ServerWsMessage): void;
    /** the first-time read prompt, shown to each screen as its level allows (SETTINGS-107) */
    consent?: ConsentDesk;
    /** the open live sockets by address (NETWORK-21) */
    sockets: SocketCounts;
    /** whether other devices may connect now, told with every heartbeat so a page re-reads it
     * when it changes (FIRSTRUN-06) */
    networkOn?: () => boolean;
    /** the clock a screen's message budget runs on: a test's own (testing.md, "Time under load") */
    now?: () => number;
    /** who may send each message: the daemon's is `WS_MESSAGE_WHO`, a test's its own */
    messageWho?: Readonly<Record<ScreenMessage['type'], Who>>;
}

export function sendTo(ws: WebSocket, msg: ServerWsMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
    }
}

/* each screen over MAX_BUFFERED_BYTES, until it is seen under it again */
const overTheLine = new WeakMap<WebSocket, OverTheLine>();
/* the screens skipped while over it: they missed something, and nothing on the page would say so */
const missedWhileOver = new WeakSet<WebSocket>();

/* A screen is sent nothing directly while its queue is over the line, or while it is marked
 * skipped: the welcome that is coming carries the same data (NETWORK-26). */
function holdsBack(ws: WebSocket): boolean {
    return missedWhileOver.has(ws) || ws.bufferedAmount > MAX_BUFFERED_BYTES;
}

export function broadcastTo(
    clients: ReadonlySet<WebSocket>,
    msg: ServerWsMessage,
    droppablePositionFrame: boolean,
    opts: {
        now?: () => number;
        /** welcomes a screen again, once its queue is down to CAUGHT_UP_BYTES after missing messages */
        catchUp?: (ws: WebSocket) => void;
    } = {},
): void {
    const now = opts.now ?? monotonicMs;
    const encoded = JSON.stringify(msg);
    for (const ws of clients) {
        if (ws.readyState !== WebSocket.OPEN) continue;
        const skipped = missedWhileOver.has(ws);
        /* a skipped screen is welcomed only once its queue is nearly empty: a welcome sent while
         * it is just under the line puts it back over, and a slow screen would loop (NETWORK-26) */
        if (
            skipped ? ws.bufferedAmount > CAUGHT_UP_BYTES : ws.bufferedAmount > MAX_BUFFERED_BYTES
        ) {
            /* a screen that doesn't read would make the daemon queue everything it is sent, but
             * one that is reading a big welcome is over the line for a moment: cut it only when
             * it is still over a grace later; it reconnects to a fresh state (NETWORK-25) */
            const nowMs = now();
            const state = overTheLine.get(ws) ?? startOverTheLine(nowMs, ws.bufferedAmount);
            overTheLine.set(ws, state);
            missedWhileOver.add(ws);
            if (isCutOff(state, ws.bufferedAmount, nowMs)) {
                debug('a screen has %d bytes unread: cut off', ws.bufferedAmount);
                ws.terminate();
            }
            continue;
        }
        overTheLine.delete(ws);
        if (skipped && opts.catchUp) {
            missedWhileOver.delete(ws);
            opts.catchUp(ws);
            continue;
        }
        missedWhileOver.delete(ws);
        // Backpressure coalescing on slow Wi-Fi clients (H7)
        if (droppablePositionFrame && ws.bufferedAmount > 32768) {
            continue;
        }
        ws.send(encoded);
    }
}

/** `broadcastTo` the host's screens, welcoming again one that missed messages while over the line. */
export function sendToAll(
    host: WsHost,
    msg: ServerWsMessage,
    droppablePositionFrame: boolean,
): void {
    broadcastTo(host.clients, msg, droppablePositionFrame, {
        catchUp: ws => sendWelcome(host, ws),
    });
}

/** Closes every screen's socket and forgets them, at shutdown. */
export function closeAllClients(clients: Set<WebSocket>): void {
    for (const ws of clients) {
        try {
            ws.close();
        } catch {
            /* Recovered: shutting down: a socket that is already closed needs nothing more. */
        }
    }
    clients.clear();
}

/* the screens opened from the PC itself, by the socket (the asker `pc`): the rest are other
 * devices (FIRSTRUN-08) */
const onThePc = new WeakSet<WebSocket>();

/** The open screens that are not on the PC itself: a phone or tablet. A second tab on the PC is
 * not one (FIRSTRUN-08). */
export function countAway(clients: ReadonlySet<WebSocket>): number {
    let n = 0;
    for (const ws of clients) {
        if (ws.readyState === WebSocket.OPEN && !onThePc.has(ws)) n++;
    }
    return n;
}

export function countOpenClients(clients: ReadonlySet<WebSocket>): number {
    let n = 0;
    for (const ws of clients) {
        if (ws.readyState === WebSocket.OPEN) n++;
    }
    return n;
}

/** The app-level heartbeat every two seconds: it tells a screen the PC is alive (H7). */
export function startHeartbeat(host: WsHost): NodeJS.Timeout {
    return setInterval(() => {
        host.broadcast(heartbeat(host));
    }, 2000);
}

/** The current views for one client (it may have missed earlier ones). */
function sendViews(packs: PackCatalog, ws: WebSocket, gameId: string, state: GameState): void {
    const views = packs.viewsMessage(gameId, state);
    if (views) sendTo(ws, views);
}

function heartbeat(host: WsHost): ServerWsMessage {
    return {
        type: 'heartbeat',
        sessionId: host.live.sessionId,
        seq: host.live.seq,
        timestamp: wallClockMs(),
        connectedClients: countOpenClients(host.clients),
        screensAway: countAway(host.clients),
        ...(host.networkOn ? { networkOn: host.networkOn() } : {}),
    };
}

/** What a screen is sent when it opens, and again when it is caught up: the whole picture. */
export function sendWelcome(host: WsHost, ws: WebSocket): void {
    const { live, store } = host;
    const openCount = countOpenClients(host.clients);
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
        unsupportedVersion: live.unsupportedVersion,
        readingStopped: host.readingStopped(),
        connectedClients: openCount,
        screensAway: countAway(host.clients),
        ...(host.networkOn ? { networkOn: host.networkOn() } : {}),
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
}

function sendWelcomeToClient(host: WsHost, ws: WebSocket): void {
    sendWelcome(host, ws);
    const openCount = countOpenClients(host.clients);
    if (openCount > 1) host.broadcast(heartbeat(host));
}

/** Messages from a screen: a paired device or the PC may change pins and overlays. */
function handleClientMessage(
    host: WsHost,
    ws: WebSocket,
    from: { msg: ScreenMessage; asker: Asker },
): void {
    const { msg } = from;
    const { live } = host;
    switch (msg.type) {
        case 'resync':
            /* a full state is asked for again and again by a screen that isn't reading the last:
             * not while that socket's queue is over the line, or the bound is a way round (NETWORK-25) */
            if (holdsBack(ws)) return;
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
                timestamp: wallClockMs(),
                target: live.activeSpotlight,
            });
            return;
        case 'trail':
            live.activeTrail = msg.trail && msg.trail.waypoints.length > 0 ? msg.trail : null;
            host.broadcast({ type: 'ui:trail', timestamp: wallClockMs(), trail: live.activeTrail });
            return;
        case 'pin:done':
        case 'pin:resetGame':
        case 'pin:custom:upsert':
        case 'pin:custom:delete':
            return handlePinMessage(host, ws, { msg, asker: from.asker });
    }
}

type PinMessage = Extract<ScreenMessage, { type: `pin:${string}` }>;

/** A change to the pins every screen shows. Who may fill how much of the room is by who asked. */
function handlePinMessage(
    host: WsHost,
    ws: WebSocket,
    from: { msg: PinMessage; asker: Asker },
): void {
    const { msg, asker } = from;
    const { store } = host;
    const limits = asker.kind === 'unpaired' ? UNPAIRED_PIN_LIMITS : PIN_LIMITS;
    switch (msg.type) {
        case 'pin:done': {
            const next = mayNameGame(host, store.completedPins, msg.gameId)
                ? setPinDoneWithin(limits, store.completedPins, msg)
                : null;
            if (next === null) return refusedMarks(host, ws);
            commitCompletedPins(host, next);
            return;
        }
        case 'pin:resetGame':
            commitCompletedPins(host, resetGamePins(store.completedPins, msg.gameId));
            return;
        case 'pin:custom:upsert': {
            const next = mayNameGame(host, store.customPins, msg.gameId)
                ? upsertCustomPin(store.customPins, msg.gameId, msg.pin, limits)
                : null;
            if (next === null) return refusedNote(host, ws, msg);
            commitCustomPins(host, next);
            return;
        }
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
        timestamp: wallClockMs(),
        gameId: live.activeGameId,
        stateSchemaVersion: live.activeSchemaVersion,
        capabilities: live.activeCapabilities,
        state: live.currentState,
        played: live.played,
    });
    sendViews(host.packs(), ws, live.activeGameId, live.currentState);
}

/* A pin names a game a loaded pack provides, or one that already holds pins (so a note made before
 * its plugin went can still be edited or unmarked): any device may write, and the game is a string
 * of its choosing (NETWORK-25). */
function mayNameGame(host: WsHost, held: Record<string, unknown>, gameId: string): boolean {
    const gid = gameId.trim();
    return host.packs().provides(gid) || Object.hasOwn(held, gid);
}

/* A mark that wasn't kept (a game no pack provides, no room, bad input): its screen is told what
 * is kept, so it isn't left showing a mark that the next welcome would drop. Not while its queue
 * is over the line. */
function refusedMarks(host: WsHost, ws: WebSocket): void {
    if (holdsBack(ws)) return;
    sendTo(ws, {
        type: 'ui:completedPins',
        timestamp: wallClockMs(),
        completedPins: host.store.completedPins,
    });
}

/* A new note that wasn't kept is answered with its id and the page's own stamp of that save, not the
 * whole list (about 1 MB at the bounds: 36 ms, #377), to a page that sent a stamp. A refused edit of a note the daemon holds is the exception: the screen shows the
 * edit, so it needs the kept version back, and dropping the note would lose it. */
function refusedNote(
    host: WsHost,
    ws: WebSocket,
    msg: Extract<PinMessage, { type: 'pin:custom:upsert' }>,
): void {
    if (holdsBack(ws)) return;
    const gameId = msg.gameId.trim();
    const held = host.store.customPins[gameId]?.some(p => p.id === msg.pin.id) ?? false;
    if (held)
        return sendTo(ws, {
            type: 'ui:customPins',
            timestamp: wallClockMs(),
            customPins: host.store.customPins,
        });
    /* a page from before ui:pinRefused rejects it as an unknown type, and keeps the note: it is
     * answered with the list, as it always was. A page that stamps its saves takes the id. */
    if (msg.pin.savedAt === undefined)
        return sendTo(ws, {
            type: 'ui:customPins',
            timestamp: wallClockMs(),
            customPins: host.store.customPins,
        });
    sendTo(ws, {
        type: 'ui:pinRefused',
        timestamp: wallClockMs(),
        gameId,
        pinId: msg.pin.id,
        savedAt: msg.pin.savedAt,
    });
}

/** Saves and shares new done marks; null means the request changed nothing. */
function commitCompletedPins(host: WsHost, next: CompletedPins | null): void {
    if (!next) return;
    host.store.setCompletedPins(next);
    host.broadcast({ type: 'ui:completedPins', timestamp: wallClockMs(), completedPins: next });
}

function commitCustomPins(host: WsHost, next: CustomPins | null): void {
    if (!next) return;
    host.store.setCustomPins(next);
    host.broadcast({ type: 'ui:customPins', timestamp: wallClockMs(), customPins: next });
}

/** One screen's socket, from its welcome to its close. Its Origin was checked at the upgrade
 * (http-routes.ts), so it is Mabel's own page. `asker` is who opened it: a device removed
 * since has its socket closed (PAIRING-14), so it holds for the socket's life. */
export function handleWsConnection(host: WsHost, ws: WebSocket, asker: Asker): void {
    const { clients } = host;
    if (asker.kind === 'pc') onThePc.add(ws);
    clients.add(ws);
    sendWelcomeToClient(host, ws);
    /* what a screen may do is fixed for its socket's life: a paired device or the PC may answer */
    const screen: ConsentScreen = {
        canChange: asker.kind !== 'unpaired',
        send: text => {
            if (ws.readyState === WebSocket.OPEN) ws.send(text);
        },
    };
    host.consent?.open(screen);

    /* checked before the frame is parsed: a screen that floods is closed (1008), not served */
    const budget = new MessageBudget(host.now ?? monotonicMs);
    ws.on('message', raw => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!budget.take()) {
            debug('a screen sent too many messages: closed');
            ws.close(CLOSE_POLICY, 'too many messages');
            return;
        }
        try {
            const parsed = ClientWsMessageSchema.safeParse(JSON.parse(wsFrameText(raw)));
            if (!parsed.success) return;
            const msg = parsed.data;
            /* an app from before the token was dropped (a tab left open across the update) still
             * sends its token first; there is nothing to check it against, so it's ignored */
            if (msg.type === 'auth') return;
            const refusal = refusalFor((host.messageWho ?? WS_MESSAGE_WHO)[msg.type], asker);
            if (refusal !== null) return void debug('%s refused: %s', msg.type, refusal);
            handleClientMessage(host, ws, { msg, asker });
        } catch (e) {
            /* Reported: reportHandlerError drops a SyntaxError quietly (a frame that is not JSON, but
             * also a SyntaxError thrown inside the handler) and logs any other failure; the
             * socket keeps serving later messages */
            reportHandlerError('WebSocket message', e);
        }
    });

    /* ws closes the screen itself (1009 for a frame over maxPayload, 1002 for a bad frame) and
     * then emits the error: with no listener it would be thrown and stop the daemon. */
    ws.on('error', e => reportHandlerError('WebSocket', e));

    ws.on('close', () => {
        clients.delete(ws);
        host.consent?.close(screen);
        if (clients.size > 0) {
            host.broadcast(heartbeat(host));
        }
    });
}
