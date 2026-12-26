import fs from 'node:fs';
import path from 'node:path';
import { guardNotNull, type GameState } from '@gameslate/sdk';
import {
    CompletedPinsFileSchema,
    CustomPinsFileSchema,
    GuidesFileSchema,
    PersistedLastSessionSchema,
    readPersistedJson,
    writePrivateFile,
    writePrivateFileOrThrow,
    type PersistedLastSession,
} from '../config/boundaries.js';
import type { Guides } from '../guides/guide-store.js';
import type { PackCatalog, PackProvider } from '../pack/pack-views.js';
import {
    boundCompletedPins,
    boundCustomPins,
    type CompletedPins,
    type CustomPins,
} from './pin-store.js';
import { monotonicMs, wallClockMs } from '@gameslate/sources';

/* Live samples arrive many times a second; the last session is a resume snapshot, not a log. */
const SESSION_WRITE_INTERVAL_MS = 3000;

/**
 * Which plugin build read a state: a launch wrapper's, as it said (it loaded its plugins when the
 * game started, and keeps them across a deploy or a plugin update in the cog); `'unknown'` from a
 * wrapper older than that record; `'loaded'` for the daemon's own loaded build.
 */
export type StateReader = PackProvider | 'loaded' | 'unknown';

/** The build a session is kept under, or why none can be kept. */
export type KeptUnder = PackProvider | { notKept: string };

/* A title-phase state (the title screen, an attract demo) is never the player's progress
 * (`GamePhaseSchema`); the run's other states before play are kept from by the caller
 * (`PlayerProgress.played`), as a state alone can't say whether its run had reached play. */
const isTitle = (state: GameState): boolean => state.phase === 'title';

/* A daemon before #86 kept title states (an attract demo's level) as the last session: such a
 * file holds no session played, so none is shown until the next play writes one (SHELL-28). */
function playedSession(
    saved: PersistedLastSession | null,
    file: string,
): PersistedLastSession | null {
    if (!saved || !isTitle(saved.state)) return saved;
    console.warn(`[gameslate] Ignoring ${file}: it holds a title screen, not a session played`);
    return null;
}

/** The build a session of `gameId` is kept under, or why none can be kept: a session must be
 * shown later through the build that read it, and the loaded packs must have the game. */
export function sessionReader(gameId: string, reader: StateReader, packs: PackCatalog): KeptUnder {
    const loaded = packs.findProvider(gameId);
    if (!loaded) return { notKept: `no loaded plugin provides ${gameId}` };
    if (reader === 'loaded') return loaded;
    if (reader === 'unknown') {
        return { notKept: `${gameId}'s launch wrapper doesn't say which plugin build reads it` };
    }
    return reader;
}

/**
 * What the daemon keeps for the player across restarts, in ~/.config/gameslate (owner-only):
 * pins marked done, custom map notes, and the last game's state (a page that opens with no game
 * running learns which game was last played from it; it shows none of that game, SHELL-23).
 */
const MAX_UNREADABLE_COPIES = 20;

export class PlayerStore {
    completedPins: CompletedPins;
    customPins: CustomPins;
    guides: Guides;
    lastSession: PersistedLastSession | null;
    private lastSessionWriteAt = -Infinity;
    /* the last session's latest state, held back by the write interval */
    private sessionUnwritten = false;
    private staleReported: string | null = null;
    private notKeptReported: string | null = null;
    private readonly files: { session: string; completed: string; custom: string; guides: string };

    constructor(private readonly dir: string) {
        this.files = {
            session: path.join(dir, 'last-session.json'),
            completed: path.join(dir, 'completed-pins.json'),
            custom: path.join(dir, 'custom-pins.json'),
            guides: path.join(dir, 'guides.json'),
        };
        this.lastSession = playedSession(
            readPersistedJson(this.files.session, PersistedLastSessionSchema) ?? null,
            this.files.session,
        );
        this.completedPins = this.readBounded(
            this.files.completed,
            CompletedPinsFileSchema,
            boundCompletedPins,
            {},
        );
        this.customPins = this.readBounded(
            this.files.custom,
            CustomPinsFileSchema,
            boundCustomPins,
            {},
        );
        this.guides = this.readGuides();
    }

    setCompletedPins(next: CompletedPins): void {
        this.completedPins = next;
        writePrivateFile(this.dir, this.files.completed, JSON.stringify(next, null, 2) + '\n');
    }

    setCustomPins(next: CustomPins): void {
        this.customPins = next;
        writePrivateFile(this.dir, this.files.custom, JSON.stringify(next, null, 2) + '\n');
    }

    /** A guide's icon, as the daemon made it, or null when there is none. `id` is a guide's (a safe
     * file name). Any other failure to read it throws: a file there that can't be read is not
     * the same as no icon. */
    guideIcon(id: string): Buffer | null {
        try {
            return fs.readFileSync(path.join(this.dir, 'guide-icons', `${id}.png`));
        } catch (e) {
            if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return null;
            throw e;
        }
    }

    /** Throws when the icon can't be written; the save then goes on without one. */
    setGuideIcon(id: string, png: Buffer): void {
        const dir = path.join(this.dir, 'guide-icons');
        writePrivateFileOrThrow(dir, path.join(dir, `${id}.png`), png);
    }

    /** An icon left behind harms nothing (its guide is gone, so nothing asks for it), so a failure
     * to remove one is said in the log and the removal that already happened stands. */
    removeGuideIcon(id: string): void {
        try {
            fs.rmSync(path.join(this.dir, 'guide-icons', `${id}.png`), { force: true });
        } catch (e) {
            /* Recovered: a guide icon that cannot be removed is logged; a leftover icon file is
             * harmless */
            console.error(
                `[gameslate] Could not remove the icon of guide ${id}: ${e instanceof Error ? e.message : String(e)}`,
            );
        }
    }

    /** A guide list is what the player typed: when the file can't be read whole, it is kept
     * beside itself as `guides.json.unreadable` before the next save writes the file again, so
     * nothing is lost without a trace. A copy already there is never written over: a different
     * file goes to `.unreadable.1`, `.2`, ... and one the same as a copy is not kept twice. */
    private readGuides(): Guides {
        const file = this.files.guides;
        const read = readPersistedJson(file, GuidesFileSchema);
        if (read !== undefined && read.dropped.length === 0) return read.guides;
        if (!fs.existsSync(file)) return {};
        this.keepUnreadable(file, 'every guide');
        for (const why of read?.dropped ?? []) console.warn(`[gameslate] Dropped a guide: ${why}`);
        return read?.guides ?? {};
    }

    /**
     * Pins as saved, cut to the bounds of a write (pin-store.ts) when the file holds more: the
     * oldest go. The file as it was is kept beside it first (`.over-cap`, never written over), so
     * the next save of the cut records loses nothing for good. A game no pack provides is not
     * dropped first: the packs aren't loaded yet, and a game whose plugin is only missing today
     * keeps its notes.
     */
    private readBounded<T extends Record<string, unknown[]>>(
        file: string,
        schema: Parameters<typeof readPersistedJson<T>>[1],
        bound: (records: T) => T,
        none: T,
    ): T {
        const saved = readPersistedJson(file, schema);
        if (saved === undefined) {
            /* a file that is there but can't be read is kept before the next save writes over it
             * (NETWORK-29); a first run has none */
            if (fs.existsSync(file)) this.keepUnreadable(file, 'all of the pins');
            return none;
        }
        const read = saved;
        const bounded = bound(read);
        /* an empty list holds nothing, and the cut drops it: that alone is no loss to keep a copy for */
        const withoutEmpty = Object.fromEntries(
            Object.entries(read).filter(([, list]) => list.length > 0),
        );
        if (JSON.stringify(bounded) === JSON.stringify(withoutEmpty)) return bounded;
        const kept = this.keepBeside(file, '.over-cap');
        console.warn(
            kept === null
                ? `[gameslate] ${file} held more than GameSlate keeps: the oldest were cut, and ${MAX_UNREADABLE_COPIES} copies of it are kept already, so this one is not`
                : `[gameslate] ${file} held more than GameSlate keeps: the oldest were cut, and the file as it was is kept as ${kept}`,
        );
        return bounded;
    }

    private keepUnreadable(file: string, what: string): void {
        const kept = this.keepBeside(file, '.unreadable');
        guardNotNull(
            kept,
            `${file} could not be read and ${MAX_UNREADABLE_COPIES} copies are kept already`,
        );
        console.warn(`[gameslate] Kept ${file} as ${kept}: not ${what} could be read`);
    }

    /** Copies the file to `file + ext`, never over a copy: a different file goes to `ext.1`, `.2`,
     * ... and one the same as a copy is not kept twice. Returns where it is kept, or null when
     * MAX_UNREADABLE_COPIES are kept already. */
    private keepBeside(file: string, ext: string): string | null {
        const bytes = fs.readFileSync(file);
        for (let n = 0; n < MAX_UNREADABLE_COPIES; n++) {
            const kept = n === 0 ? `${file}${ext}` : `${file}${ext}.${n}`;
            try {
                fs.copyFileSync(file, kept, fs.constants.COPYFILE_EXCL);
                return kept;
            } catch (e) {
                if (!(e instanceof Error && 'code' in e && e.code === 'EEXIST')) throw e;
                if (fs.readFileSync(kept).equals(bytes)) return kept;
            }
        }
        return null;
    }

    /** Throws when the file can't be written: the guide was not kept, and the route says so. */
    setGuides(next: Guides): void {
        writePrivateFileOrThrow(this.dir, this.files.guides, JSON.stringify(next, null, 2) + '\n');
        this.guides = next;
    }

    /** Remembers the latest state and the plugin build that read it; written at once when
     * `force`, else at most every 3 s. */
    private recordSession(
        gameId: string,
        plugin: PackProvider,
        state: GameState,
        force: boolean,
    ): void {
        this.notKeptReported = null;
        /* partners are other people, playing now: a restored session must not show where they
         * were when the game closed (COOP-03) */
        const { partners: _live, ...kept } = state;
        this.lastSession = { gameId, plugin: { ...plugin }, state: kept, updatedAt: wallClockMs() };
        this.sessionUnwritten = true;
        if (!force && monotonicMs() - this.lastSessionWriteAt < SESSION_WRITE_INTERVAL_MS) return;
        this.writeSession();
    }

    /** A state before play (SHELL-28) changes nothing kept: the session kept is the last one
     * played, written now when `force` (play just left for the title, or the game stopped) and
     * the interval held its latest state back. */
    holdSession(force: boolean): void {
        if (force && this.sessionUnwritten) this.writeSession();
    }

    private writeSession(): void {
        this.lastSessionWriteAt = monotonicMs();
        this.sessionUnwritten = false;
        writePrivateFile(this.dir, this.files.session, JSON.stringify(this.lastSession) + '\n');
    }

    /** Records a state the player played under the build that read it, or, when none can be
     * kept, forgets the saved session: it is no longer the last one played (`sessionReader`).
     * A state before play is never passed here (`holdSession`). */
    keepSession(gameId: string, reader: KeptUnder, state: GameState, force: boolean): void {
        if (!('notKept' in reader)) {
            this.recordSession(gameId, reader, state, force);
            return;
        }
        /* once per reason: each later sample of the same game changes nothing */
        if (reader.notKept === this.notKeptReported) return;
        this.notKeptReported = reader.notKept;
        console.error(`[gameslate] Not keeping the session: ${reader.notKept}`);
        this.lastSession = null;
        this.sessionUnwritten = false;
        try {
            fs.rmSync(this.files.session, { force: true });
        } catch (e) {
            /* Recovered: a session file that can't be removed is logged; it is replaced the next time
             * a session is saved, or left stale */
            const why = e instanceof Error ? e.message : String(e);
            console.error(`[gameslate] Could not remove ${this.files.session}: ${why}`);
        }
    }

    /** Logs why the saved session can't be shown with `packs`, once per reason (a reload that
     * leaves it stale for the same reason says nothing new). */
    reportStaleSession(packs: PackCatalog): void {
        const stale = staleSessionReason(this.lastSession, packs);
        if (stale && stale !== this.staleReported) {
            console.error(`[gameslate] Not showing the last session: ${stale}`);
        }
        this.staleReported = stale;
    }
}

/**
 * Why a saved session can't be shown with the plugins loaded now, or null when it can (or there
 * is none). A state only means something to the build that read it: another build's pack may
 * expect counters the state lacks (its views throw), and the screens evaluate its conditions too.
 *
 * A stale file is ignored, not deleted: the next live session overwrites it, and going back to
 * the build that wrote it (a rolled-back update, a plugin shown again) makes it valid again.
 */
export function staleSessionReason(
    session: PersistedLastSession | null,
    packs: PackCatalog,
): string | null {
    if (!session) return null;
    const loaded = packs.findProvider(session.gameId);
    const saved = `${session.plugin.id} ${session.plugin.version}`;
    if (!loaded) return `no loaded plugin provides ${session.gameId} (saved by ${saved})`;
    if (loaded.id === session.plugin.id && loaded.version === session.plugin.version) return null;
    return `${session.gameId} was saved by ${saved}, but ${loaded.id} ${loaded.version} is loaded`;
}

/** The saved session when the loaded plugins can show it, else null (`staleSessionReason`). */
export function usableLastSession(
    session: PersistedLastSession | null,
    packs: PackCatalog,
): PersistedLastSession | null {
    return session && staleSessionReason(session, packs) === null ? session : null;
}
