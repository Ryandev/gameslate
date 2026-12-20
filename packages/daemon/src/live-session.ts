import crypto from 'node:crypto';
import type {
    GameCapability,
    GameState,
    MapTrail,
    SessionEvent,
    SpotlightTarget,
} from '@gameslate/sdk';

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
    recentEvents: SessionEvent[];
    activeSpotlight: SpotlightTarget | null;
    activeTrail: MapTrail | null;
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
        recentEvents: [],
        activeSpotlight: null,
        activeTrail: null,
    };
}
