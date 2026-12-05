import type { CustomMapPin } from '@gameslate/sdk';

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
    const gid = gameId.trim();
    const key = pinKey.trim();
    if (!validGameId(gid) || key.length === 0 || key.length > MAX_PIN_KEY_CHARS) return null;
    const keys = new Set(completed[gid] ?? []);
    if (done) keys.add(key);
    else keys.delete(key);
    return withList(completed, gid, [...keys].slice(-MAX_COMPLETED_PINS_PER_GAME));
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
): CustomPins | null {
    const gid = gameId.trim();
    const label = pin.label.trim();
    if (!validGameId(gid) || label.length === 0) return null;
    const note = pin.note?.trim();
    const normalized: CustomMapPin = { ...pin, label, note: note || undefined };
    const list = [...(custom[gid] ?? [])];
    const at = list.findIndex(p => p.id === normalized.id);
    if (at >= 0) list[at] = normalized;
    else list.push(normalized);
    return { ...custom, [gid]: list.slice(-MAX_CUSTOM_PINS_PER_GAME) };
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
