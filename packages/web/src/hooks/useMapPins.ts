import { useMemo } from 'react';
import type { CustomMapPin, MapLandmark } from '@mabelguide/sdk';
import { makePinKey } from '../ai/llm.js';
import { deleteCustomPin, resetGamePins, setPinDone, upsertCustomPin } from '../map/pinState.js';
import { nextSavedAt } from '../session/liveMessages.js';
import { KEY_NOTE_SAVED, noteHoldsKey, type HoldsKey } from '../notes/keyNotes.js';
import type { LiveSession } from './useLiveSession.js';

/* time to read two sentences */
const KEY_NOTE_MS = 8000;

/**
 * Pins the player marks by hand: ticked-off pins and their own map notes. Changes apply here at
 * once and go to the daemon, which shares them with every other screen.
 */
export function useMapPins(
    live: LiveSession,
    flashToast: (msg: string, ms?: number) => void,
    /** whether a text holds a key (CHAT-30) */
    isKey: HoldsKey,
) {
    const { gameId, gameIdRef, gameState, activeTrail, send, broadcastTrail } = live;
    const locationId = gameState?.locationId;
    const manualDoneForGame = useMemo(
        () => new Set(live.completedPinsByGame[gameId ?? ''] ?? []),
        [live.completedPinsByGame, gameId],
    );
    const customPinsForGame = useMemo(
        () => live.customPinsByGame[gameId ?? ''] ?? [],
        [live.customPinsByGame, gameId],
    );
    const customPinsForLocation = useMemo(
        () =>
            locationId !== undefined
                ? customPinsForGame.filter(cp => cp.locationId === locationId)
                : [],
        [customPinsForGame, locationId],
    );
    /* the game being played right now, even before React has re-rendered with it */
    const activeGameId = () => gameIdRef.current ?? gameId;
    const trailEndsAt = (pinId: string) =>
        activeTrail?.trail?.waypoints.some(w => w.landmarkId === pinId) ?? false;

    const upsertPin = (pin: CustomMapPin) => {
        const gid = activeGameId();
        if (!gid) return;
        const stamped = {
            ...pin,
            savedAt: nextSavedAt(
                customPinsForGame.find(p => p.id === pin.id),
                Date.now(),
            ),
        };
        live.updateCustomPins(all => upsertCustomPin(all, gid, stamped));
        send({ type: 'pin:custom:upsert', gameId: gid, pin: stamped });
        if (noteHoldsKey(pin, isKey)) flashToast(KEY_NOTE_SAVED, KEY_NOTE_MS);
        else flashToast(`Saved note: ${pin.label}`);
    };
    const deletePin = (pinId: string) => {
        const gid = activeGameId();
        if (!gid) return;
        live.updateCustomPins(all => deleteCustomPin(all, gid, pinId));
        send({ type: 'pin:custom:delete', gameId: gid, pinId });
        if (trailEndsAt(pinId)) broadcastTrail(null);
        flashToast('Removed map note');
    };
    const togglePinDone = (lm: MapLandmark, done: boolean) => {
        const gid = activeGameId();
        if (!gid || !gameState) return;
        const pinKey = makePinKey(gameState.locationId, lm.id);
        live.updateCompletedPins(all => setPinDone(all, gid, pinKey, done));
        send({ type: 'pin:done', gameId: gid, pinKey, done });
        if (done && trailEndsAt(lm.id)) broadcastTrail(null);
    };
    const resetManualPins = () => {
        const gid = activeGameId();
        if (!gid) return;
        live.updateCompletedPins(all => resetGamePins(all, gid));
        send({ type: 'pin:resetGame', gameId: gid });
        flashToast('Reset manually marked map pins');
    };

    return {
        manualDoneForGame,
        customPinsForGame,
        customPinsForLocation,
        upsertPin,
        deletePin,
        togglePinDone,
        resetManualPins,
    };
}
