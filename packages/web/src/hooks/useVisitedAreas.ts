import { useEffect, useMemo, useState } from 'react';
import type { SessionEvent } from '@gameslate/sdk';
import { z } from 'zod';
import { loadJson } from '../settings/appConfig.js';

/*
 * The areas this device has seen the player in, per game (SPOILERS-12): the live state's place,
 * and the daemon's "entered" events, which reach back past this page's load. A device that
 * wasn't watching doesn't know an area was visited, and keeps its name back until it does.
 * The live place counts only once its run has reached play (`playerPlaceOf`): an attract demo's
 * level or a boot screen's place is no area visited (SPOILERS-30).
 */

export const visitedKeyForGame = (gameId: string) => `gameslate.visited.${gameId}`;

/*
 * The place ids come from the plugin's decoder, so a plugin could send endless new ones and fill
 * the device's storage. No game has this many areas; past it the oldest are forgotten.
 */
export const MAX_VISITED_AREAS = 2000;

/** The visited set with the player's place (`here`) and the entered events added; the same set
 * when nothing is new. */
export function addVisited(
    visited: readonly string[],
    here: string | undefined,
    events: readonly SessionEvent[],
    gameId: string,
): readonly string[] {
    const seen = new Set(visited);
    const add = [
        ...(here !== undefined ? [here] : []),
        ...events.filter(e => e.gameId === gameId && e.kind === 'stage_entered').map(e => e.key),
    ].filter(id => !seen.has(id));
    return add.length === 0 ? visited : [...visited, ...new Set(add)].slice(-MAX_VISITED_AREAS);
}

export function useVisitedAreas(
    gameId: string | null,
    here: string | undefined,
    events: readonly SessionEvent[],
): ReadonlySet<string> {
    const [visited, setVisited] = useState<{ gameId: string | null; ids: readonly string[] }>({
        gameId: null,
        ids: [],
    });
    const ids =
        visited.gameId === gameId || !gameId
            ? visited.ids
            : loadJson(visitedKeyForGame(gameId), z.array(z.string()), []);
    useEffect(() => {
        if (!gameId) return;
        const next = addVisited(ids, here, events, gameId);
        if (next === ids && visited.gameId === gameId) return;
        setVisited({ gameId, ids: next });
        try {
            localStorage.setItem(visitedKeyForGame(gameId), JSON.stringify(next));
        } catch {
            /* Recovered: storage full or blocked: the areas stay visited for this visit */
        }
    }, [gameId, here, events, ids, visited.gameId]);
    return useMemo(() => new Set(ids), [ids]);
}
