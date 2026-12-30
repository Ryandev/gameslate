import crypto from 'node:crypto';
import { wallClockMs } from '@mabelguide/sources';
import type {
    GameCapability,
    GameState,
    MapTrail,
    ReadingStopped,
    ServerWsMessage,
    SessionEvent,
    SpotlightTarget,
    UnsupportedVersion,
} from '@mabelguide/sdk';

/** What every screen is shown now: the daemon's one live record, shared by the ingest path and
 * the WebSocket sessions so a new screen's welcome matches what the others already have. */
export interface LiveSession {
    readonly sessionId: string;
    seq: number;
    activeGameId: string | null;
    activeSchemaVersion: number | null;
    activeCapabilities: GameCapability[];
    currentState: GameState | null;
    /** whether `currentState` is the player's: its run has reached play (SHELL-28) */
    played: boolean;
    unsupportedBuild: string | null;
    /** the same line in plain words, when it is a found game in an unchecked version (SHELL-32) */
    unsupportedVersion: UnsupportedVersion | null;
    /** a game whose plugin failed a read, until it reads again or stops (REPORTS-25) */
    readingStopped: ReadingStopped | null;
    recentEvents: SessionEvent[];
    activeSpotlight: SpotlightTarget | null;
    activeTrail: MapTrail | null;
}

/** The place the player is in now in `gameId`, when that game is the one streaming. */
export function locationIn(live: LiveSession, gameId: string): string | null {
    return live.activeGameId === gameId ? (live.currentState?.locationId ?? null) : null;
}

export function newLiveSession(): LiveSession {
    return {
        sessionId: crypto.randomBytes(8).toString('hex'),
        seq: 1,
        activeGameId: null,
        activeSchemaVersion: null,
        activeCapabilities: [],
        currentState: null,
        played: false,
        unsupportedBuild: null,
        unsupportedVersion: null,
        readingStopped: null,
        recentEvents: [],
        activeSpotlight: null,
        activeTrail: null,
    };
}

/** Entering a place: a new game forgets the last one's events and overlays; a new place in the
 * same game takes the spotlight and trail off every screen. */
export function clearOnEntry(
    live: LiveSession,
    entry: { isNewGame: boolean; now: number },
    broadcast: (msg: ServerWsMessage) => void,
): void {
    if (entry.isNewGame) {
        live.recentEvents = [];
        live.activeSpotlight = null;
        live.activeTrail = null;
        return;
    }
    if (live.activeSpotlight) {
        live.activeSpotlight = null;
        broadcast({ type: 'ui:spotlight', timestamp: entry.now, target: null });
    }
    if (live.activeTrail) {
        live.activeTrail = null;
        broadcast({ type: 'ui:trail', timestamp: entry.now, trail: null });
    }
}

/** The game stopped: its last state is kept, and every screen is told. Nothing for a game that
 * isn't the active one. */
export function stopLiveGame(
    live: LiveSession,
    gameId: string,
    host: {
        keep: (gameId: string, state: GameState) => void;
        broadcast: (msg: ServerWsMessage) => void;
        now?: () => number;
    },
): void {
    if (live.activeGameId !== gameId) return;
    if (live.currentState) host.keep(gameId, live.currentState);
    live.activeGameId = null;
    live.currentState = null;
    live.activeSpotlight = null;
    live.activeTrail = null;
    live.seq++;
    host.broadcast({
        type: 'game:stopped',
        sessionId: live.sessionId,
        seq: live.seq,
        timestamp: (host.now ?? wallClockMs)(),
        gameId,
    });
}

/** One event of the live session: kept for screens that join, and sent to those open. */
export function emitSessionEvent(
    live: LiveSession,
    event: SessionEvent,
    broadcast: (msg: ServerWsMessage) => void,
): void {
    live.recentEvents = [...live.recentEvents, event].slice(-60);
    live.seq++;
    broadcast({ type: 'event', sessionId: live.sessionId, seq: live.seq, event });
}

/** The player entered a place: logged as a stage (not one before play, which the caller skips). */
export function emitStageEntered(
    live: LiveSession,
    entry: { gameId: string; state: GameState; now: number },
    broadcast: (msg: ServerWsMessage) => void,
): void {
    emitSessionEvent(
        live,
        {
            id: crypto.randomBytes(6).toString('hex'),
            timestamp: entry.now,
            gameId: entry.gameId,
            kind: 'stage_entered',
            key: entry.state.locationId,
        },
        broadcast,
    );
}
