import { useCallback, useState } from 'react';
import { z } from 'zod';
import type { ViewedArea } from './useViewedArea.js';

/* SHELL-64: the area the Map was opened on without the player in it survives a reload of the tab
 * (the page reloading itself for a new web app, or a hand reload), as the open page and Settings
 * already do. Per tab, so another tab or a later visit starts from the player's own place. */

export const VIEWED_AREA_KEY = 'mabel.viewedArea';

const SavedAreaSchema = z.object({
    gameId: z.string().nullable(),
    locationId: z.string(),
    wasFollowing: z.boolean(),
    layerId: z.string().optional(),
    askedFor: z.string().optional(),
});

/** The area saved by this tab, or null: none, or one an older page wrote in another shape. */
export function readViewedArea(
    storage: Pick<Storage, 'getItem'> = sessionStorage,
): ViewedArea | null {
    const raw = storage.getItem(VIEWED_AREA_KEY);
    if (raw === null) return null;
    let json: unknown;
    try {
        json = JSON.parse(raw);
    } catch {
        /* Recovered: a value that isn't JSON is no saved area, so the Map opens on the player's own place. */
        return null;
    }
    const parsed = SavedAreaSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
}

/** The area as `useState` holds it, saved to this tab with every change. */
export function useSavedViewedArea(): [ViewedArea | null, (area: ViewedArea | null) => void] {
    const [area, setArea] = useState<ViewedArea | null>(() => readViewedArea());
    const set = useCallback((next: ViewedArea | null) => {
        saveViewedArea(next);
        setArea(next);
    }, []);
    return [area, set];
}

/** Saves the area, or forgets it when the visit is over. The place left from (`cameFrom`) is not kept. */
export function saveViewedArea(
    area: ViewedArea | null,
    storage: Pick<Storage, 'setItem' | 'removeItem'> = sessionStorage,
): void {
    if (area === null) {
        storage.removeItem(VIEWED_AREA_KEY);
        return;
    }
    const { gameId, locationId, wasFollowing, layerId, askedFor } = area;
    storage.setItem(
        VIEWED_AREA_KEY,
        JSON.stringify({ gameId, locationId, wasFollowing, layerId, askedFor }),
    );
}
