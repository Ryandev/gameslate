import path from 'node:path';
import type { GameState } from '@gameslate/sdk';
import {
    CompletedPinsFileSchema,
    CustomPinsFileSchema,
    PersistedLastSessionSchema,
    readPersistedJson,
    writePrivateFile,
    type PersistedLastSession,
} from './boundaries.js';
import type { CompletedPins, CustomPins } from './pin-store.js';

/* Live samples arrive many times a second; the last session is a resume snapshot, not a log. */
const SESSION_WRITE_INTERVAL_MS = 3000;

/**
 * What the daemon keeps for the player across restarts, in ~/.config/gameslate (owner-only):
 * pins marked done, custom map notes, and the last game state (shown before a game starts).
 */
export class PlayerStore {
    completedPins: CompletedPins;
    customPins: CustomPins;
    lastSession: PersistedLastSession | null;
    private lastSessionWriteAt = 0;
    private readonly files: { session: string; completed: string; custom: string };

    constructor(private readonly dir: string) {
        this.files = {
            session: path.join(dir, 'last-session.json'),
            completed: path.join(dir, 'completed-pins.json'),
            custom: path.join(dir, 'custom-pins.json'),
        };
        this.lastSession =
            readPersistedJson(this.files.session, PersistedLastSessionSchema) ?? null;
        this.completedPins = readPersistedJson(this.files.completed, CompletedPinsFileSchema) ?? {};
        this.customPins = readPersistedJson(this.files.custom, CustomPinsFileSchema) ?? {};
    }

    setCompletedPins(next: CompletedPins): void {
        this.completedPins = next;
        writePrivateFile(this.dir, this.files.completed, JSON.stringify(next, null, 2) + '\n');
    }

    setCustomPins(next: CustomPins): void {
        this.customPins = next;
        writePrivateFile(this.dir, this.files.custom, JSON.stringify(next, null, 2) + '\n');
    }

    /** Remembers the latest state; written at once when `force`, else at most every 3 s. */
    recordSession(gameId: string, state: GameState, force = false): void {
        const now = Date.now();
        this.lastSession = { gameId, state, updatedAt: now };
        if (!force && now - this.lastSessionWriteAt < SESSION_WRITE_INTERVAL_MS) return;
        this.lastSessionWriteAt = now;
        writePrivateFile(this.dir, this.files.session, JSON.stringify(this.lastSession) + '\n');
    }
}
