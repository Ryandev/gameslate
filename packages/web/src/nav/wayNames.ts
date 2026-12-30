import type { MapLayer } from '@mabelguide/sdk';
import type { FloorExit } from './floorExits.js';

/*
 * What a tag calls a floor of a place whose floors have no buttons (MAP-317): the way to it, with
 * a count where several floors lie the same way ("Upper floor", "2nd upper floor"), never a name.
 */

export type Side = 'upper' | 'lower' | 'other';

export const sideOf = (direction: FloorExit['direction']): Side =>
    direction === 'up' ? 'upper' : direction === 'level' ? 'other' : 'lower';

/** The side the floor a way comes from lies on, seen from where it ends. */
export const opposite = (direction: FloorExit['direction']): Side =>
    direction === 'up' ? 'lower' : direction === 'level' ? 'other' : 'upper';

const SUFFIX: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };
const ordinal = (n: number) =>
    `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : (SUFFIX[n % 10] ?? 'th')}`;

/** The words for the `rank`th floor (1 is the nearest) on a side; no count where it is the only one. */
export function wayName(side: Side, rank: number, several: boolean): string {
    const count = several && rank > 1 ? `${ordinal(rank)} ` : '';
    const words = `${count}${side} floor`;
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Each way's name, by the floors it leads to: nearest in height first on its side. A floor with no
 * height given counts as the nearest. */
export function wayNames(
    ways: readonly Pick<FloorExit, 'direction' | 'to'>[],
    layers: readonly MapLayer[],
    from: string,
): string[] {
    const height = (id: string) => layers.find(l => l.id === id)?.yRange?.[0] ?? 0;
    const at = height(from);
    return ways.map(w => {
        const side = sideOf(w.direction);
        const same = [...new Set(ways.filter(o => sideOf(o.direction) === side).map(o => o.to))];
        const away = (id: string) => Math.abs(height(id) - at);
        same.sort((a, b) => away(a) - away(b));
        return wayName(side, same.indexOf(w.to) + 1, same.length > 1);
    });
}
