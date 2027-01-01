import type { Catalogue } from '../../catalogue/catalogue-schema.js';
import type { ActorNotesFile } from '../../map/actor-notes.js';
import type { BuiltPictures } from '../../map/pin-picture.js';
import type { PackTheme } from '../../theme/theme-schema.js';
import type { LocationMeta, SharedLayer } from '../../registry-schema.js';

/*
 * What the count of the full list reads (docs/specs/game-support.md, SUPPORT-50), and how a count is
 * told. Pure: `readBuiltGame` (host) reads the files.
 */

/** A game's maps and pictures as a build on a player's PC made them. */
export interface BuiltGame extends BuiltPictures {
    actors: ReadonlySet<string>;
    icons: ReadonlySet<string>;
    actorNotes: ActorNotesFile['actors'] | null;
    locations: Readonly<Record<string, LocationMeta>>;
    sharedLayers: readonly SharedLayer[];
    /** the generated lists, by file name: what a set's `localSource` names */
    lists: ReadonlyMap<string, unknown>;
}

export interface FullCountInput {
    catalogue: Catalogue;
    theme?: PackTheme | undefined;
    /** absent: only what the pack alone can say is counted */
    built?: BuiltGame | undefined;
}

/** What was found of one feature. */
export interface FoundCount {
    have: number;
    /** how many Mabel lists: the whole when the total is Mabel's, and the least the game has when not */
    listed: number;
    /** the listed ones without it, by name, in the pack's own order */
    missing: string[];
    /** how many more there are that the whole leaves out (`leavesOut` of the feature's count) */
    leftOut?: number;
}

export type FoundCounts = Partial<Record<string, FoundCount>>;

/* a second thing of one name is told apart by its number: "Chest, Fire Temple (2)" */
function numbered(names: readonly string[]): string[] {
    const met = new Map<string, number>();
    return names.map(name => {
        const nth = (met.get(name) ?? 0) + 1;
        met.set(name, nth);
        return nth === 1 ? name : `${name} (${nth})`;
    });
}

/** Counts things by name: each row is one thing. */
export function tally<T>(
    things: readonly T[],
    nameOf: (thing: T) => string,
    has: (thing: T) => boolean,
): FoundCount {
    const missing = numbered(things.filter(t => !has(t)).map(nameOf));
    return { have: things.length - missing.length, listed: things.length, missing };
}

/** The same with things of one name taken as one: it has it when any of them does. */
export function tallyNames<T>(
    things: readonly T[],
    nameOf: (thing: T) => string,
    has: (thing: T) => boolean,
): FoundCount {
    const byName = new Map<string, boolean>();
    for (const t of things) byName.set(nameOf(t), (byName.get(nameOf(t)) ?? false) || has(t));
    return tally(
        [...byName],
        ([name]) => name,
        ([, found]) => found,
    );
}
