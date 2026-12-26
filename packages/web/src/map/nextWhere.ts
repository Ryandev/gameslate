import {
    effectiveLandmarkKind,
    type MapLandmark,
    type MapLayer,
    type NextGoal,
} from '@gameslate/sdk';
import type { MapPanelProps } from './map-types.js';

/*
 * Where Next is when its pin is not on the floor shown (MAP-460, MAP-462): the floor that holds it,
 * and the way out of the shown map that leads straight to its place. Both read what `nextGoal`
 * says, so what the level holds back and the Map's switch rule them as they rule the ring.
 */

/** The floor of the shown place whose pins hold the goal's pin; none for another place or no floor. */
export function nextFloorId(
    goal: NextGoal | null | undefined,
    shownLocationId: string,
    layers: readonly MapLayer[],
): string | undefined {
    if (!goal || goal.locationId !== shownLocationId) return undefined;
    return layers.find(layer => layer.landmarks.some(lm => lm.id === goal.pinId))?.id;
}

export interface NextExitAsk {
    goal: NextGoal | null | undefined;
    shownLocationId: string;
    /** the shown floor's pins */
    landmarks: readonly MapLandmark[];
    /** the player's position in this map's world; null when it isn't known or isn't on this map */
    from: readonly [number, number, number] | null;
}

const distanceSquared = (a: readonly number[], b: readonly number[]) =>
    a.reduce((sum, n, i) => sum + (n - (b[i] ?? 0)) ** 2, 0);

/**
 * The pin of kind `exit` whose `area` is Next's place, when Next is in another place: the nearest to
 * the player of several, and none of several when the player's position is not known.
 */
export function nextExitPinId(ask: NextExitAsk): string | undefined {
    const { goal, from } = ask;
    if (!goal || goal.locationId === ask.shownLocationId) return undefined;
    const exits = ask.landmarks.filter(
        lm => effectiveLandmarkKind(lm) === 'exit' && lm.area === goal.locationId,
    );
    const [only, ...more] = exits;
    if (!only) return undefined;
    if (more.length === 0) return only.id;
    if (!from) return undefined;
    return exits.reduce((best, lm) =>
        distanceSquared(lm.world, from) < distanceSquared(best.world, from) ? lm : best,
    ).id;
}

/**
 * The pin the ring goes to on the floor shown: the one Next names here, else the drawn way out that
 * leads straight to Next's place (MAP-463); none with the switch off.
 */
export function nextPinOnFloor(
    p: Pick<MapPanelProps, 'mapOptions' | 'nextPinId' | 'gameState' | 'locationId'>,
    layer: MapLayer,
    pins: { landmarks: readonly MapLandmark[]; nextGoal: NextGoal | null | undefined },
): string | undefined {
    if (p.mapOptions.showNextMark === false) return undefined;
    if (p.nextPinId) return p.nextPinId;
    const drawn = new Set(pins.landmarks.map(lm => lm.id));
    const at = p.gameState?.locationId === p.locationId ? p.gameState.position : null;
    return nextExitPinId({
        goal: pins.nextGoal,
        shownLocationId: p.locationId,
        landmarks: layer.landmarks.filter(lm => drawn.has(lm.id)),
        from: at ? [at.x, at.y, at.z] : null,
    });
}
