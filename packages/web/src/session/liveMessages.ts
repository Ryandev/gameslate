import type {
    CustomMapPin,
    GameState,
    MapTrail,
    OptionalStateField,
    PackViews,
    Position3D,
    ReadingStopped,
    UnsupportedVersion,
    ServerWsMessage,
    ClientWsMessage,
    SessionEvent,
    SpotlightTarget,
} from '@mabelguide/sdk';

export type ConnStatus = 'connecting' | 'live' | 'offline';

/** Where this client is in the daemon's message stream; survives reconnects so it can resume. */
export interface ConnCursor {
    sessionId: string;
    lastSeq: number;
    backoffMs: number;
    /** A resync is out and not answered yet: ask once, until `state:full` or `hello` (NETWORK-22). */
    resyncAsked: boolean;
}

export const INITIAL_BACKOFF_MS = 600;
/** Events kept per game (the AI prompt only looks at the recent ones). */
const EVENTS_KEPT = 60;
/** A walked-trail point is only added once the player has moved this far (world units). */
const TRAIL_MIN_STEP = 2.5;
const TRAIL_MAX_POINTS = 250;
/** Height bands for re-rendering on movement: the map redraws on a room or floor change. */
const FLOOR_BAND = 2;

/** What server messages may change. The hook backs it with React state and localStorage. */
/** What each hello and heartbeat says of the PC's other devices (FIRSTRUN-06, 08). */
export interface PcFacts {
    screensAway: number | null;
    networkOn: boolean | null;
}

const pcFactsOf = (msg: {
    screensAway?: number | undefined;
    networkOn?: boolean | undefined;
}): PcFacts => ({
    screensAway: msg.screensAway ?? null,
    networkOn: msg.networkOn ?? null,
});

export interface LiveSink {
    setConnStatus: (status: ConnStatus) => void;
    bumpRegistrySync: () => void;
    /** A guide was saved or removed: read the list again (GUIDES-18). */
    bumpGuides: () => void;
    setGameRunning: (running: boolean) => void;
    /** A running game the daemon can't read, with the reason; null when there's none. */
    setUnsupportedGame: (detail: string | null) => void;
    /** The same line in plain words, when it is a known game in an unchecked version (SHELL-32) */
    setUnsupportedVersion: (version: UnsupportedVersion | null) => void;
    /** The game whose plugin failed a read, until it reads again or stops (REPORTS-25). */
    setReadingStopped: (stopped: ReadingStopped | null) => void;
    setConnectedClients: (count: number) => void;
    /** What the PC says of its other devices: the screens that are not on the PC itself and whether
     * other devices may connect (FIRSTRUN-06, 08); null from a daemon that doesn't say. */
    setPcFacts: (facts: PcFacts) => void;
    /** A game's whole state, and whether it is the player's as the PC says (SHELL-28): always for
     * its kept last session; undefined from a source that doesn't say (the demo's engine). */
    adoptSession: (gameId: string, state: GameState, played: boolean | undefined) => void;
    /** the pack's views of the state, computed by the daemon */
    setPackViews: (gameId: string, views: PackViews) => void;
    mergeEvents: (gameId: string, incoming: SessionEvent[]) => void;
    appendEvent: (event: SessionEvent) => void;
    showSpotlight: (target: SpotlightTarget | null) => void;
    showTrail: (trail: MapTrail | null) => void;
    setCompletedPins: (pins: Record<string, string[]>) => void;
    setCustomPins: (pins: Record<string, CustomMapPin[]>) => void;
    /** a new note the daemon refused: only that one goes (NETWORK-31) */
    dropCustomPin: (gameId: string, pinId: string, savedAt: number) => void;
    applyPatch: (patch: Partial<GameState>, removed: OptionalStateField[]) => void;
    currentGameId: () => string | null;
    /** only the messages the daemon's schema takes (none carries the AI settings: SETTINGS-17) */
    send: (payload: ClientWsMessage) => void;
}

type Hello = Extract<ServerWsMessage, { type: 'hello' }>;

/** Recent events from `hello`, merged into this game's list without duplicates. */
export function mergeRecentEvents(
    prev: SessionEvent[],
    incoming: SessionEvent[],
    gameId: string,
): SessionEvent[] {
    const merged = prev.filter(e => e.gameId === gameId);
    const seen = new Set(merged.map(e => e.id));
    for (const e of incoming) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        merged.push(e);
    }
    return merged.slice(-EVENTS_KEPT);
}

/** A live event appended to its game's list; `added` is false for a repeat. */
export function appendEvent(
    prev: SessionEvent[],
    event: SessionEvent,
): { events: SessionEvent[]; added: boolean } {
    const base = prev.filter(e => e.gameId === event.gameId);
    if (base.some(e => e.id === event.id)) return { events: base, added: false };
    return { events: [...base.slice(-(EVENTS_KEPT - 1)), event], added: true };
}

/**
 * A state patch applied, and the fields it removed deleted. `stored` is always the new state;
 * `shown` stays the previous object when only the position moved within the same room
 * and floor band, so the panels don't re-render on every step (the map reads the live position
 * from a ref).
 */
export function patchState(
    prev: GameState,
    patch: Partial<GameState>,
    removed: OptionalStateField[],
): { stored: GameState; shown: GameState } {
    const next: GameState = { ...prev, ...patch };
    for (const k of removed) delete next[k];
    const keys = [...Object.keys(patch), ...removed];
    const onlyPosition = keys.length === 1 && keys[0] === 'position';
    const sameSpot =
        prev.position?.roomId === next.position?.roomId &&
        Math.floor((prev.position?.y ?? 0) / FLOOR_BAND) ===
            Math.floor((next.position?.y ?? 0) / FLOOR_BAND);
    return { stored: next, shown: onlyPosition && sameSpot ? prev : next };
}

/** A save's stamp: the time, and always later than the note's last, so two saves in one
 * millisecond still differ. */
export function nextSavedAt(held: CustomMapPin | undefined, now: number): number {
    return Math.max(now, (held?.savedAt ?? -Infinity) + 1);
}

/** The notes without the one the daemon refused, if it is still the save that was refused (its
 * own `savedAt` is the one named: a note saved again since has a later one, and stays);
 * `notes` itself when it held no such note. */
export function dropNote(
    notes: Record<string, CustomMapPin[]>,
    gameId: string,
    pinId: string,
    savedAt: number,
): Record<string, CustomMapPin[]> {
    const list = notes[gameId];
    if (!list?.some(p => p.id === pinId && p.savedAt === savedAt)) return notes;
    const { [gameId]: _dropped, ...rest } = notes;
    const kept = list.filter(p => p.id !== pinId);
    return kept.length === 0 ? rest : { ...rest, [gameId]: kept };
}

/** Adds a position to the walked trail (in place) once the player has moved far enough. */
export function pushTrailPoint(trail: Position3D[], pos: Position3D | null | undefined): void {
    if (!pos) return;
    const last = trail[trail.length - 1];
    if (last && Math.hypot(pos.x - last.x, pos.z - last.z) < TRAIL_MIN_STEP) return;
    trail.push(pos);
    if (trail.length > TRAIL_MAX_POINTS) trail.shift();
}

function restoreHelloExtras(msg: Hello, sink: LiveSink): void {
    if (msg.recentEvents && msg.recentEvents.length > 0) {
        const gameId = msg.activeGameId ?? msg.lastSession?.gameId ?? sink.currentGameId();
        const relevant = gameId ? msg.recentEvents.filter(e => e.gameId === gameId) : [];
        if (gameId && relevant.length > 0) sink.mergeEvents(gameId, relevant);
    }
    if (msg.activeSpotlight !== undefined) sink.showSpotlight(msg.activeSpotlight ?? null);
    if (msg.activeTrail !== undefined) sink.showTrail(msg.activeTrail ?? null);
    if (msg.completedPins !== undefined) sink.setCompletedPins(msg.completedPins);
    if (msg.customPins !== undefined) sink.setCustomPins(msg.customPins);
}

function onHello(msg: Hello, cursor: ConnCursor, sink: LiveSink): void {
    cursor.backoffMs = INITIAL_BACKOFF_MS;
    cursor.sessionId = msg.sessionId;
    cursor.lastSeq = msg.seq;
    cursor.resyncAsked = false;
    sink.setConnStatus('live');
    sink.bumpRegistrySync();
    /* a screen that was away (a dropped socket, a phone asleep) missed any guides:changed */
    sink.bumpGuides();
    sink.setGameRunning(Boolean(msg.activeGameId));
    sink.setUnsupportedGame(msg.unsupportedBuild ?? null);
    sink.setUnsupportedVersion(msg.unsupportedVersion ?? null);
    sink.setReadingStopped(msg.readingStopped ?? null);
    if (msg.connectedClients !== undefined)
        sink.setConnectedClients(Math.max(1, msg.connectedClients));
    sink.setPcFacts(pcFactsOf(msg));
    /* No game running: show where the player left off */
    if (!msg.activeGameId && msg.lastSession) {
        sink.adoptSession(msg.lastSession.gameId, msg.lastSession.state, true);
    }
    restoreHelloExtras(msg, sink);
}

type OverlayMessage = Extract<
    ServerWsMessage,
    { type: 'ui:spotlight' | 'ui:trail' | 'ui:completedPins' | 'ui:customPins' | 'ui:pinRefused' }
>;

function onPatch(
    msg: Extract<ServerWsMessage, { type: 'state:patch' }>,
    cursor: ConnCursor,
    sink: LiveSink,
): void {
    /* a gap in the stream: ask for a full state rather than patch a stale one */
    if (msg.sessionId !== cursor.sessionId || msg.baseSeq !== cursor.lastSeq) {
        /* every patch queued behind the gap lands here: the daemon answers a screen's sends against
         * a budget, so one ask per gap, not one per patch */
        if (cursor.resyncAsked) return;
        cursor.resyncAsked = true;
        sink.send({ type: 'resync' });
        return;
    }
    cursor.lastSeq = msg.seq;
    /* no `removed`: the pack still reports every field it did */
    sink.applyPatch(msg.patch, msg.removed ?? []);
}

const OVERLAY_TYPES: ReadonlySet<ServerWsMessage['type']> = new Set([
    'ui:spotlight',
    'ui:trail',
    'ui:completedPins',
    'ui:customPins',
    'ui:pinRefused',
]);

function isOverlayMessage(msg: ServerWsMessage): msg is OverlayMessage {
    return OVERLAY_TYPES.has(msg.type);
}

/* Map overlays another screen changed */
function onOverlayMessage(msg: OverlayMessage, sink: LiveSink): void {
    switch (msg.type) {
        case 'ui:spotlight':
            return sink.showSpotlight(msg.target);
        case 'ui:trail':
            return sink.showTrail(msg.trail);
        case 'ui:completedPins':
            return sink.setCompletedPins(msg.completedPins);
        case 'ui:customPins':
            return sink.setCustomPins(msg.customPins);
        case 'ui:pinRefused':
            return sink.dropCustomPin(msg.gameId, msg.pinId, msg.savedAt);
    }
}

type GameMessage = Extract<
    ServerWsMessage,
    {
        type:
            | 'game:unsupported'
            | 'game:reading'
            | 'game:stopped'
            | 'pack:views'
            | 'assets:updated'
            | 'guides:changed';
    }
>;
const GAME_TYPES: ReadonlySet<ServerWsMessage['type']> = new Set([
    'game:unsupported',
    'game:reading',
    'game:stopped',
    'pack:views',
    'assets:updated',
    'guides:changed',
]);

function isGameMessage(msg: ServerWsMessage): msg is GameMessage {
    return GAME_TYPES.has(msg.type);
}

/* What the daemon says about the game itself: unreadable, stopped, its pack's views, new assets */
function onGameMessage(msg: GameMessage, sink: LiveSink): void {
    switch (msg.type) {
        case 'game:unsupported':
            sink.setUnsupportedVersion(msg.version ?? null);
            return sink.setUnsupportedGame(msg.detail);
        case 'game:reading':
            return sink.setReadingStopped(msg.stopped);
        case 'game:stopped':
            return sink.setGameRunning(false);
        case 'pack:views':
            return sink.setPackViews(msg.gameId, msg.views);
        case 'assets:updated':
            return sink.bumpRegistrySync();
        case 'guides:changed':
            return sink.bumpGuides();
    }
}

export function handleServerMessage(
    msg: ServerWsMessage,
    cursor: ConnCursor,
    sink: LiveSink,
): void {
    if (isOverlayMessage(msg)) return onOverlayMessage(msg, sink);
    if (isGameMessage(msg)) return onGameMessage(msg, sink);
    switch (msg.type) {
        case 'hello':
            return onHello(msg, cursor, sink);
        case 'heartbeat':
            cursor.lastSeq = msg.seq;
            sink.setConnStatus('live');
            if (msg.connectedClients !== undefined) {
                sink.setConnectedClients(Math.max(1, msg.connectedClients));
            }
            sink.setPcFacts(pcFactsOf(msg));
            return;
        case 'state:full':
            cursor.sessionId = msg.sessionId;
            cursor.lastSeq = msg.seq;
            cursor.resyncAsked = false;
            sink.setGameRunning(true);
            sink.setUnsupportedGame(null);
            sink.setUnsupportedVersion(null);
            return sink.adoptSession(msg.gameId, msg.state, msg.played);
        case 'state:patch':
            return onPatch(msg, cursor, sink);
        case 'event': {
            cursor.lastSeq = msg.seq;
            const current = sink.currentGameId();
            if (!current || msg.event.gameId === current) sink.appendEvent(msg.event);
            return;
        }
        case 'daemon:shutdown':
            sink.setGameRunning(false);
            return sink.setConnStatus('offline');
    }
}
