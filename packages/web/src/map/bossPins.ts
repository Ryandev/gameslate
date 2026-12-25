import type { MapLandmark, PlacedActor } from '@gameslate/sdk';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';

/*
 * A boss's pin (MAP-364 to MAP-363). The plugins file a boss's pin under the category `bosses`, so
 * the core reads it from that and no pack needs to say anything more.
 */

export const BOSS_CATEGORY = 'bosses';

export const isBossPin = (lm: Pick<MapLandmark, 'category'>): boolean =>
    lm.category === BOSS_CATEGORY;

/* How near a live boss is to its pin, in map units, for the two to be one fight: a pin's own
 * token is about a third of this. A boss with the pin's own name is the fight wherever it is. */
export const FIGHT_NEAR_UNITS = 30;

const nameKey = (label: string): string => label.trim().toLowerCase();

/** The boss pins whose boss is live on the Map now: the pin steps back so the name shows once. */
export function foughtBossPins(
    landmarks: readonly MapLandmark[],
    enemies: readonly PlacedActor[],
    view: MapView3D,
): Set<string> {
    const live = enemies.filter(e => e.boss === true);
    const fought = new Set<string>();
    if (live.length === 0) return fought;
    const at = (w: readonly [number, number, number]) =>
        projectWorldToMap3D(view, { x: w[0], y: w[1], z: w[2], headingDeg: 0 });
    for (const lm of landmarks) {
        if (!isBossPin(lm)) continue;
        const pin = at(lm.world);
        const here = live.some(e => {
            if (nameKey(e.label) === nameKey(lm.label)) return true;
            const p = at([e.x, e.y, e.z]);
            return Math.hypot(p.u - pin.u, p.v - pin.v) <= FIGHT_NEAR_UNITS;
        });
        if (here) fought.add(lm.id);
    }
    return fought;
}
