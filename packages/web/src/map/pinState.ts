import type { CustomMapPin } from '@mabelguide/sdk';

/*
 * Per-game pin marks, shared by every screen: pins the player ticked off by hand (keyed
 * `location:pin`) and their own map notes. A game with nothing left is dropped from the record.
 */

export type CompletedPins = Record<string, string[]>;
export type CustomPins = Record<string, CustomMapPin[]>;

export function upsertCustomPin(all: CustomPins, gameId: string, pin: CustomMapPin): CustomPins {
    const list = [...(all[gameId] ?? [])];
    const idx = list.findIndex(p => p.id === pin.id);
    if (idx >= 0) list[idx] = pin;
    else list.push(pin);
    return { ...all, [gameId]: list };
}

export function deleteCustomPin(all: CustomPins, gameId: string, pinId: string): CustomPins {
    const list = (all[gameId] ?? []).filter(p => p.id !== pinId);
    const next = { ...all };
    if (list.length === 0) delete next[gameId];
    else next[gameId] = list;
    return next;
}

export function setPinDone(
    all: CompletedPins,
    gameId: string,
    pinKey: string,
    done: boolean,
): CompletedPins {
    const keys = new Set(all[gameId] ?? []);
    if (done) keys.add(pinKey);
    else keys.delete(pinKey);
    const next = { ...all };
    if (keys.size === 0) delete next[gameId];
    else next[gameId] = Array.from(keys);
    return next;
}

export function resetGamePins(all: CompletedPins, gameId: string): CompletedPins {
    const next = { ...all };
    delete next[gameId];
    return next;
}
