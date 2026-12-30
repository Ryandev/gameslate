import { useCallback, useMemo } from 'react';
import { PRODUCT_NAME } from '../brand.js';
import type { GameManifest, GameState, MapLandmark } from '@mabelguide/sdk';
import {
    effectiveLandmarkKind,
    getActiveObjectivesForDifficulty,
    isDifficultyUnknown,
    joinLevels,
    levelsHere,
    levelsOfPin,
    objectivesById,
} from '@mabelguide/sdk';

/** What the manifest says about where the player is: the location, its objectives and labels.
 * `packTitle` names the game when it has no registry entry yet. */
export function useLocationInfo(
    manifest: GameManifest | null,
    gameState: GameState | null,
    packTitle?: string,
) {
    const locationId = gameState?.locationId;
    const difficulty = gameState?.difficulty;
    const locMeta =
        manifest && locationId !== undefined ? manifest.locations[locationId] : undefined;

    const activeObjectives = useMemo(
        () =>
            manifest && locationId !== undefined
                ? getActiveObjectivesForDifficulty(manifest, locationId, difficulty)
                : [],
        [manifest, locationId, difficulty],
    );
    const difficultyUnknown = useMemo(
        () => (manifest ? isDifficultyUnknown(manifest, difficulty) : false),
        [manifest, difficulty],
    );
    const activeObjectiveIds = useMemo(
        () => new Set(activeObjectives.map(o => o.id)),
        [activeObjectives],
    );
    /** Objectives with a pin on this map (they can be spotlighted there). */
    const pinnableObjectiveIds = useMemo(() => {
        const ids = new Set<string>();
        for (const layer of locMeta?.map?.layers ?? []) {
            for (const lm of layer.landmarks) {
                if (effectiveLandmarkKind(lm) !== 'calibration' && lm.requiresObjective)
                    ids.add(lm.requiresObjective);
            }
        }
        return ids;
    }, [locMeta]);
    const diffRanks = useMemo(
        () =>
            manifest?.difficulties
                ? Object.fromEntries(
                      Object.entries(manifest.difficulties).map(([k, v]) => [k, v.rank]),
                  )
                : undefined,
        [manifest],
    );

    /* every objective the game declares, whose items and flags complete it (hints read them);
     * undefined until the manifest loads */
    const objectives = useMemo(() => (manifest ? objectivesById(manifest) : undefined), [manifest]);

    /* the place's own name: the map's caption, which the floors' buttons sit under */
    const placeTitle = locMeta?.name ?? manifest?.title ?? packTitle ?? PRODUCT_NAME;
    /* where the player is out of context, with the floor they're on where the pack gives levels
     * ("Lea Monde › Wine Cellar › Gallows", MAP-39) */
    const position = gameState?.position;
    const locationTitle = useMemo(() => {
        if (!locMeta) return placeTitle;
        return joinLevels(levelsHere(locMeta, position));
    }, [locMeta, placeTitle, position]);
    /** a pin's place out of context: the levels of the floor that holds it (MAP-39) */
    const pinPlaceTitle = useCallback(
        (lm: MapLandmark) => (locMeta ? joinLevels(levelsOfPin(locMeta, lm.id)) : placeTitle),
        [locMeta, placeTitle],
    );
    /** Age, difficulty or act: whichever the game has, for panel subtitles. */
    const contextLabel = useMemo(() => {
        if (!gameState) return '';
        if (gameState.flags?.is_adult === true) return 'Adult';
        if (gameState.flags?.is_adult === false) return 'Child';
        const diff = gameState.difficulty
            ? manifest?.difficulties?.[gameState.difficulty]
            : undefined;
        if (diff) return diff.label;
        return locMeta?.act ?? '';
    }, [gameState, manifest, locMeta]);

    return {
        locMeta,
        activeObjectives,
        activeObjectiveIds,
        difficultyUnknown,
        pinnableObjectiveIds,
        diffRanks,
        objectives,
        locationTitle,
        placeTitle,
        pinPlaceTitle,
        contextLabel,
    };
}
