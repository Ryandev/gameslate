import type { Bytes } from './bytes.js';

/**
 * What the engine says of whether an object can be seen. `unknown` is neither: a read failed, the
 * engine had not worked it out, or the core says nothing of it; it may last. All of it is as the game set it:
 * nothing here says that the object is on the screen, or in front of another.
 */
export interface UnitySeen {
    /** its GameObject and every parent are switched on (`activeInHierarchy`) */
    readonly active: 'on' | 'off' | 'unknown';
    /** its `enabled`, if the object asked for is itself a renderer (a script's isn't: ask for the
     * renderer it draws with); `none` if it isn't one */
    readonly renderer: 'on' | 'off' | 'none' | 'unknown';
    /** a sprite renderer's colour alpha, 0 for clear; null for any other object, or when not known */
    readonly alpha: number | null;
}

/** Where one object stands in its scene: x, y and z in Unity's units. */
export type UnityPlace =
    | {
          readonly kind: 'at';
          readonly at: readonly [number, number, number];
          readonly seen: UnitySeen;
      }
    /** the game has destroyed it (or never gave it an engine half) */
    | { readonly kind: 'destroyed' }
    /** not now. Call `refreshMappings()`: the game may have mapped more memory; the next poll may tell */
    | { readonly kind: 'unread'; readonly why: string };

export type UnityPlaces =
    /** one for each object asked for, in its order */
    | { readonly kind: 'read'; readonly places: readonly UnityPlace[] }
    /** final: this Unity's own memory isn't known */
    | { readonly kind: 'refused'; readonly reason: string };

/** The most addresses one call reads: about 160 objects three parents deep. */
export const MOST_PLACE_READS = 4096;
/** Past any object's depth: a chain this long is a misread. */
export const MOST_PLACE_PARENTS = 32;

export const NO_MEMORY = "memory that can't be read now";
export const TOO_MANY = 'too many reads for one call: ask for fewer objects';
export const CHANGED = 'something of its scene that changed while it was read';
export const NOT_ON_AN_OBJECT = 'no component of a GameObject';
export const NO_END = 'parents that do not end';
export const NO_NUMBER = 'a place that is no number';

export const POINTER_BYTES = 8;
export const NUMBER_BYTES = 4;
/** the most reads that tell whether one object can be seen */
export const SEEN_READS = 4;
/** the reads that check the way to one object again, beside one for each number in its path */
export const CHECK_READS = 3;

export const NOT_KNOWN: UnitySeen = { active: 'unknown', renderer: 'unknown', alpha: null };

export type Triple = readonly [number, number, number];
export type ReadMany = (addresses: readonly bigint[], byteLength: number) => Array<Bytes | null>;

/** What is known of one object so far. Its answer ends the look. */
export interface Look {
    answer: UnityPlace | null;
    readonly object: bigint;
    engineHalf: bigint;
    gameObject: bigint;
    components: bigint;
    transform: bigint;
    /** a piece of the transform: its GameObject, its tree and its number there */
    link: Bytes | null;
    /** a piece of the tree: where its lists are */
    lists: Bytes | null;
    /** its number in the tree, then each parent's, out to the outermost */
    readonly path: number[];
    /** the place each of them has in its parent */
    readonly places: Bytes[];
    seen: UnitySeen;
}

/** One read, and what to do with it. */
export interface Ask {
    readonly address: bigint;
    readonly take: (read: Bytes) => void;
    /** the place doesn't need it: when it fails, `take` isn't called and the look goes on */
    readonly isOptional?: boolean;
}

export const isSame = (a: Bytes | null, b: Bytes): boolean =>
    a !== null && a.data.every((byte, i) => byte === b.data[i]);

/* the engine writes 0 or 1; any other byte is no answer (0xff: not worked out) */
export function switchOf(byte: number): 'on' | 'off' | 'unknown' {
    if (byte === 1) return 'on';
    return byte === 0 ? 'off' : 'unknown';
}

/** The part of an object that holds several fields, read in one. */
export interface Piece {
    readonly start: number;
    readonly bytes: number;
}

export function pieceOf(fields: ReadonlyArray<readonly [at: number, bytes: number]>): Piece {
    let [start, end] = [Infinity, 0];
    for (const [at, bytes] of fields)
        [start, end] = [Math.min(start, at), Math.max(end, at + bytes)];
    return { start, bytes: end - start };
}
