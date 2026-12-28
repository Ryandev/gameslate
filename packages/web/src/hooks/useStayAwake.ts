import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { readSaved, STORAGE_KEYS } from '../settings/appConfig.js';
import type { PanelId } from '../settings/appConfig.js';
import { ScreenStayAwake } from '../wakelock.js';

/* undefined until the player chooses; anything unreadable counts as not chosen (SETTINGS-366) */
const savedChoice = () =>
    z.boolean().optional().catch(undefined).parse(readSaved(STORAGE_KEYS.stayAwake));

function saveChoice(on: boolean): void {
    try {
        localStorage.setItem(STORAGE_KEYS.stayAwake, JSON.stringify(on));
    } catch {
        /* Recovered: storage full or blocked: the choice holds for this visit */
    }
}

/**
 * Keeps the screen on while the player wants it (SETTINGS-361 to 366). The choice is saved on the
 * device; before one is made, a page that shows only the Map (a tablet on a stand) turns it on.
 * Browsers only grant a wake lock after a user gesture, so while it's wanted and not held, a tap
 * anywhere tries again. `stayAwakeHeld` is whether a lock is held right now.
 */
export function useStayAwake(enabledPanels: readonly PanelId[]) {
    const [choice, setChoice] = useState(savedChoice);
    const [stayAwakeHeld, setHeld] = useState(false);
    const lockRef = useRef<ScreenStayAwake | null>(null);

    const mapOnly = enabledPanels.length === 1 && enabledPanels[0] === 'map';
    const stayAwakeOn = choice ?? mapOnly;

    useEffect(() => {
        const lock = (lockRef.current ??= new ScreenStayAwake(setHeld));
        if (!stayAwakeOn) {
            lock.disable();
            setHeld(false);
            return;
        }
        /* the answer arrives through setHeld; a refusal is a normal answer, not an error */
        void lock.enable().then(setHeld);
        const onTap = () => {
            /* a refusal leaves held false and the lock's onChange says so */
            if (!lock.holding()) void lock.enable();
        };
        /* a touch counts as a user gesture on its release (pointerup, click), not on pointerdown,
         * whose refusal could still be on its way when the release asks and would answer it too */
        const taps = ['pointerup', 'click'] as const;
        for (const type of taps) window.addEventListener(type, onTap);
        return () => {
            for (const type of taps) window.removeEventListener(type, onTap);
        };
    }, [stayAwakeOn]);

    useEffect(() => () => lockRef.current?.disable(), []);

    const toggleStayAwake = () => {
        const next = !stayAwakeOn;
        saveChoice(next);
        setChoice(next);
    };
    return { stayAwakeOn, stayAwakeHeld, toggleStayAwake };
}
