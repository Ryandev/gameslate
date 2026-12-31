import { actorLabelToSlug, type MapLandmark, type PlacedActor } from '@mabelguide/sdk';
import type { ActorNotes } from '../notes/actorNotes.js';
import { findProjectWorldToMap3D, type MapView3D } from './map-projection.js';

/*
 * A boss's pin (MAP-364 to MAP-366). The plugins file a boss's pin under the category `bosses`, so
 * the core reads it from that and no pack needs to say anything more.
 */

export const BOSS_CATEGORY = 'bosses';

export const isBossPin = (lm: Pick<MapLandmark, 'category'>): boolean =>
    lm.category === BOSS_CATEGORY;

/**
 * The actor notes a boss's pin has: every key that is a run of the words of its name, slugged the same
 * way, only the longest of keys within one another (MAP-386). Its card and its picture both ask here.
 */
export function bossNotesKeys(
    notes: ActorNotes,
    lm: Pick<MapLandmark, 'label' | 'category'>,
): string[] {
    if (!isBossPin(lm)) return [];
    const slug = `_${actorLabelToSlug(lm.label)}_`;
    const matched = Object.keys(notes).filter(key => key !== '' && slug.includes(`_${key}_`));
    const wordsOf = (key: string) => new Set(key.split('_'));
    const within = (a: string, b: string) => [...wordsOf(a)].every(w => wordsOf(b).has(w));
    return matched.filter(
        key => !matched.some(o => wordsOf(o).size > wordsOf(key).size && within(key, o)),
    );
}

/* Only the fallback, for a live boss whose name isn't in the pin's: how near it is, in the
 * Map's viewport units, for the two to be one fight. It is a fixed number, so it is a different
 * length on every map (the viewBox is the pack's); nothing the map knows gives the pin's drawn
 * size, so the names decide first. Replace it once a pin's size in viewport units is known. */
export const FIGHT_NEAR_UNITS = 30;

/* A name's words: letters and digits of any script, lower case, so "Slogra, Gaibon" has two. */
const nameWords = (label: string): string[] =>
    label
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(w => w !== '');

/* The live boss's name is the pin's, or all of its words are among the pin's ("Slogra" in
 * "Slogra and Gaibon"), never part of a word ("Death" in "Deathstroke"). */
export function nameIsInPin(liveName: string, pinLabel: string): boolean {
    const words = nameWords(liveName);
    const pinWords = new Set(nameWords(pinLabel));
    return words.length > 0 && words.every(w => pinWords.has(w));
}

/**
 * The boss pins whose boss is live on the Map now, each with the ids of the live bosses of its
 * fight: the pin steps back so the name shows once.
 */
export function foughtBossPins(
    landmarks: readonly MapLandmark[],
    enemies: readonly PlacedActor[],
    view: MapView3D,
): Map<string, string[]> {
    const live = enemies.filter(e => e.boss === true);
    const fought = new Map<string, string[]>();
    if (live.length === 0) return fought;
    const at = (w: readonly [number, number, number]) =>
        findProjectWorldToMap3D(view, { x: w[0], y: w[1], z: w[2], headingDeg: 0 });
    for (const lm of landmarks) {
        if (!isBossPin(lm)) continue;
        const pin = at(lm.world);
        /* a pin behind a camera floor's camera isn't drawn (MAP-549), so it steps back for no one */
        if (!pin) continue;
        const here = live.filter(e => {
            if (nameIsInPin(e.label, lm.label)) return true;
            const p = at([e.x, e.y, e.z]);
            return p !== undefined && Math.hypot(p.u - pin.u, p.v - pin.v) <= FIGHT_NEAR_UNITS;
        });
        if (here.length > 0)
            fought.set(
                lm.id,
                here.map(e => e.id),
            );
    }
    return fought;
}
