import type { CustomMapPin } from '@mabelguide/sdk';

/*
 * The players' pin records, shared by every screen: pins marked done, and custom map notes. Pure:
 * each operation returns the new records, or null when the request changes nothing (bad input or
 * nothing to remove), so the daemon persists and broadcasts only real changes.
 */

export type CompletedPins = Record<string, string[]>;
export type CustomPins = Record<string, CustomMapPin[]>;

const MAX_GAME_ID_CHARS = 80;
const MAX_PIN_KEY_CHARS = 160;
export const MAX_COMPLETED_PINS_PER_GAME = 2500;
export const MAX_CUSTOM_PINS_PER_GAME = 500;
/* Any device may write these and every screen is sent them all in its welcome (NETWORK-25), so
 * they are bounded in all: by count, and by their JSON length, which a count can't bound (a control
 * character is six characters in JSON). The length is counted in UTF-16 code units (what
 * `String.length` gives), not bytes: a non-ASCII character is up to three bytes on disk and on the
 * wire, so the byte size can exceed the cap. Together a welcome stays near 3 MiB, below a screen's queue
 * line (pin-store.test.ts). Unpaired devices may use only part of that, as they may of the sockets
 * (NETWORK-21), so the PC's and the paired devices' notes always have room. */
export interface PinLimits {
    games: number;
    custom: number;
    completed: number;
    /** the JSON length of all the custom notes, and of all the done marks */
    customChars: number;
    completedChars: number;
}
export const MAX_GAMES_WITH_PINS = 100;
export const MAX_CUSTOM_PINS_TOTAL = 1500;
export const MAX_COMPLETED_PINS_TOTAL = 8000;
export const PIN_LIMITS: PinLimits = {
    games: MAX_GAMES_WITH_PINS,
    custom: MAX_CUSTOM_PINS_TOTAL,
    completed: MAX_COMPLETED_PINS_TOTAL,
    customChars: 1.5 * 1024 * 1024,
    completedChars: 1.25 * 1024 * 1024,
};
const UNPAIRED_SHARE = 0.6;
export const UNPAIRED_PIN_LIMITS: PinLimits = {
    games: PIN_LIMITS.games * UNPAIRED_SHARE,
    custom: PIN_LIMITS.custom * UNPAIRED_SHARE,
    completed: PIN_LIMITS.completed * UNPAIRED_SHARE,
    customChars: PIN_LIMITS.customChars * UNPAIRED_SHARE,
    completedChars: PIN_LIMITS.completedChars * UNPAIRED_SHARE,
};

const countOf = (records: Record<string, unknown[]>): number =>
    Object.values(records).reduce((n, list) => n + list.length, 0);
const charsOf = (records: unknown): number => JSON.stringify(records).length;

/** Whether a write may go in: an addition not into a new game past the games limit, nor past the
 * count; and nothing that makes the JSON longer than the bound (a smaller one always may, so a
 * file already over can be edited down). */
function mayWrite(
    change: {
        records: Record<string, unknown[]>;
        next: Record<string, unknown[]>;
        gid: string;
        adds: boolean;
    },
    bounds: { games: number; count: number; chars: number },
): boolean {
    const { records, next, gid, adds } = change;
    if (adds && records[gid] === undefined && Object.keys(records).length >= bounds.games)
        return false;
    if (adds && countOf(records) >= bounds.count) return false;
    const grown = charsOf(next);
    return grown <= bounds.chars || grown <= charsOf(records);
}

/**
 * Records read from a file, cut to the bounds of a write. What is cut is the oldest: the newest
 * games are last in the file (a mark moves its game to the end) and each list's newest entries are
 * last. The caller keeps the original beside the file when this changes anything.
 */
function boundRecords<T>(
    records: Record<string, T[]>,
    bounds: { games: number; count: number; chars: number; perGame: number },
): Record<string, T[]> {
    const kept: [string, T[]][] = [];
    let count = 0;
    /* The length of JSON.stringify of what is kept, to the character, so a file `mayWrite` accepted
     * at the limit is not cut at the next start: the braces, then per game `"gid":[]` and commas. */
    let chars = 2;
    for (const [gid, list] of Object.entries(records).reverse().slice(0, bounds.games)) {
        const entries: T[] = [];
        const gameChars = JSON.stringify(gid).length + 3 + (kept.length > 0 ? 1 : 0);
        for (const entry of [...list].reverse()) {
            const size = JSON.stringify(entry).length + (entries.length > 0 ? 1 : 0);
            const next = chars + (entries.length === 0 ? gameChars : 0) + size;
            if (count >= bounds.count || entries.length >= bounds.perGame || next > bounds.chars)
                break;
            entries.unshift(entry);
            count += 1;
            chars = next;
        }
        if (entries.length > 0) kept.unshift([gid, entries]);
    }
    return Object.fromEntries(kept);
}
export const boundCustomPins = (records: CustomPins, limits = PIN_LIMITS): CustomPins =>
    boundRecords(records, {
        games: limits.games,
        count: limits.custom,
        chars: limits.customChars,
        perGame: MAX_CUSTOM_PINS_PER_GAME,
    });
export const boundCompletedPins = (records: CompletedPins, limits = PIN_LIMITS): CompletedPins =>
    boundRecords(records, {
        games: limits.games,
        count: limits.completed,
        chars: limits.completedChars,
        perGame: MAX_COMPLETED_PINS_PER_GAME,
    });

const validGameId = (gid: string) => gid.length > 0 && gid.length <= MAX_GAME_ID_CHARS;

/** A game's list, or the game removed when the list is empty. */
function withList<T>(records: Record<string, T[]>, gid: string, list: T[]): Record<string, T[]> {
    const { [gid]: _old, ...rest } = records;
    return list.length === 0 ? rest : { ...rest, [gid]: list };
}

export function setPinDone(
    completed: CompletedPins,
    gameId: string,
    pinKey: string,
    done: boolean,
): CompletedPins | null {
    return setPinDoneWithin(PIN_LIMITS, completed, { gameId, pinKey, done });
}

/** `setPinDone` for a device that may use only `limits` of the room (unpaired ones). */
export function setPinDoneWithin(
    limits: PinLimits,
    completed: CompletedPins,
    mark: { gameId: string; pinKey: string; done: boolean },
): CompletedPins | null {
    const { gameId, pinKey, done } = mark;
    const gid = gameId.trim();
    const key = pinKey.trim();
    if (!validGameId(gid) || key.length === 0 || key.length > MAX_PIN_KEY_CHARS) return null;
    const keys = new Set(completed[gid] ?? []);
    const adds = done && !keys.has(key);
    if (done) keys.add(key);
    else keys.delete(key);
    const next = withList(completed, gid, [...keys].slice(-MAX_COMPLETED_PINS_PER_GAME));
    const bounds = { games: limits.games, count: limits.completed, chars: limits.completedChars };
    return mayWrite({ records: completed, next, gid, adds }, bounds) ? next : null;
}

export function resetGamePins(completed: CompletedPins, gameId: string): CompletedPins | null {
    const gid = gameId.trim();
    if (!gid || !completed[gid]) return null;
    return withList<string>(completed, gid, []);
}

export function upsertCustomPin(
    custom: CustomPins,
    gameId: string,
    pin: CustomMapPin,
    limits: PinLimits = PIN_LIMITS,
): CustomPins | null {
    const gid = gameId.trim();
    const label = pin.label.trim();
    if (!validGameId(gid) || label.length === 0) return null;
    const note = pin.note?.trim();
    const normalized: CustomMapPin = { ...pin, label, note: note || undefined };
    const list = [...(custom[gid] ?? [])];
    const at = list.findIndex(p => p.id === normalized.id);
    /* a replaced note leaves its place and goes last, so the cap drops an older one, not it */
    if (at >= 0) list.splice(at, 1);
    list.push(normalized);
    /* the game moves to the end, as a mark's does: it is the newest, so a cut never takes it (NETWORK-27) */
    const next = withList(custom, gid, list.slice(-MAX_CUSTOM_PINS_PER_GAME));
    const bounds = { games: limits.games, count: limits.custom, chars: limits.customChars };
    return mayWrite({ records: custom, next, gid, adds: at < 0 }, bounds) ? next : null;
}

/** Deleting a note also clears its done mark; `completed` is null when that didn't change. */
export function deleteCustomPin(
    records: { custom: CustomPins; completed: CompletedPins },
    gameId: string,
    pinId: string,
): { custom: CustomPins; completed: CompletedPins | null } | null {
    const gid = gameId.trim();
    const id = pinId.trim();
    const pins = records.custom[gid];
    if (!gid || !id || !pins) return null;
    const removed = pins.find(p => p.id === id);
    const custom = withList(
        records.custom,
        gid,
        pins.filter(p => p.id !== id),
    );
    const done = records.completed[gid];
    if (!removed || !done) return { custom, completed: null };
    const doneKey = `${removed.locationId}:${removed.id}`;
    const remaining = done.filter(k => k !== doneKey);
    return {
        custom,
        completed:
            remaining.length === done.length ? null : withList(records.completed, gid, remaining),
    };
}
