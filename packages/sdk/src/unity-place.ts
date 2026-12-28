import { z } from 'zod';
import type { Bytes } from './bytes.js';
import { guard, guardNotNull } from './guard.js';

/*
 * Where a Unity object stands, read from the engine's own memory (docs/specs/unity-mono.md, "Where
 * an object stands"). The engine keeps the places of a whole tree of objects side by side: each
 * one's own, relative to its parent, and which parent that is.
 *
 * Everything is read through the plugin's `readMany`, so it reaches nothing `read` doesn't. The game
 * goes on meanwhile: every step checks that the one before led where the engine would have it, and
 * the way is read again at the end, so a place read by a way that changed isn't given.
 */

const Offset = z.number().int().nonnegative();
const UnityNativeOffsetsSchema = z.object({
    /** in the managed object: its engine half, 0 once it is destroyed (`m_CachedPtr`) */
    cachedPointer: Offset,
    /** in a component's engine half, a transform's too: the GameObject it is on */
    gameObject: Offset,
    /** in a GameObject: its list of components; and in the list, the first: always the transform */
    components: Offset,
    firstComponent: Offset,
    /** in a transform: the tree it is in, and its number there */
    tree: Offset,
    index: Offset,
    /** in a tree, by number: the places, each one's parent (below 0 for none), the transforms */
    places: Offset,
    parents: Offset,
    transforms: Offset,
    /** one place: its size, and where in it the rotation and the scale are, after the position */
    place: z.object({ bytes: Offset, rotation: Offset, scale: Offset }),
    /** what tells whether it can be seen; a core before sdk 0.34.0 says nothing of it */
    seen: z
        .object({
            /** in a GameObject: a byte, 1 while it and every parent are switched on */
            active: Offset,
            /** in a renderer: a byte, 1 while it is enabled */
            enabled: Offset,
            /** what the first word of a component is when it is a renderer, one for each kind */
            renderers: z.array(Offset),
            /** of a sprite's renderer: its first word, and the alpha of its colour */
            sprite: z.object({ kind: Offset, alpha: Offset }),
        })
        .optional(),
});
/** Where one build of Unity keeps what a place is made of. */
export type UnityNativeOffsets = z.infer<typeof UnityNativeOffsetsSchema>;

export const UnityNativeSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('known'), offsets: UnityNativeOffsetsSchema }),
    z.object({ kind: z.literal('refused'), reason: z.string() }),
]);
/** Whether the core knows this build of Unity's own memory, or why it doesn't. */
export type UnityNative = z.infer<typeof UnityNativeSchema>;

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

const NO_MEMORY = "memory that can't be read now";
const TOO_MANY = 'too many reads for one call: ask for fewer objects';
const CHANGED = 'something of its scene that changed while it was read';
const NOT_ON_AN_OBJECT = 'no component of a GameObject';
const NO_END = 'parents that do not end';
const NO_NUMBER = 'a place that is no number';

const POINTER_BYTES = 8;
const NUMBER_BYTES = 4;
/** the most reads that tell whether one object can be seen */
const SEEN_READS = 4;
/** the reads that check the way to one object again, beside one for each number in its path */
const CHECK_READS = 3;

const NOT_KNOWN: UnitySeen = { active: 'unknown', renderer: 'unknown', alpha: null };

type Triple = readonly [number, number, number];
type ReadMany = (addresses: readonly bigint[], byteLength: number) => Array<Bytes | null>;

/** What is known of one object so far. Its answer ends the look. */
interface Look {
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
interface Ask {
    readonly address: bigint;
    readonly take: (read: Bytes) => void;
    /** the place doesn't need it: when it fails, `take` isn't called and the look goes on */
    readonly isOptional?: boolean;
}

const isSame = (a: Bytes | null, b: Bytes): boolean =>
    a !== null && a.data.every((byte, i) => byte === b.data[i]);

/* the engine writes 0 or 1; any other byte is no answer (0xff: not worked out) */
function switchOf(byte: number): 'on' | 'off' | 'unknown' {
    if (byte === 1) return 'on';
    return byte === 0 ? 'off' : 'unknown';
}

/** The part of an object that holds several fields, read in one. */
interface Piece {
    readonly start: number;
    readonly bytes: number;
}

function pieceOf(fields: ReadonlyArray<readonly [at: number, bytes: number]>): Piece {
    let [start, end] = [Infinity, 0];
    for (const [at, bytes] of fields)
        [start, end] = [Math.min(start, at), Math.max(end, at + bytes)];
    return { start, bytes: end - start };
}

/* a point given in an object's own space, in its parent's */
function toParent(
    [x, y, z]: Triple,
    place: Bytes,
    { rotation, scale }: UnityNativeOffsets['place'],
): Triple {
    const [qx, qy] = [place.readFloatLE(rotation), place.readFloatLE(rotation + 4)];
    const [qz, qw] = [place.readFloatLE(rotation + 8), place.readFloatLE(rotation + 12)];
    const px = x * place.readFloatLE(scale);
    const py = y * place.readFloatLE(scale + 4);
    const pz = z * place.readFloatLE(scale + 8);
    /* turned by the quaternion q: p + 2(w(q x p) + q x (q x p)) */
    const [cx, cy, cz] = [qy * pz - qz * py, qz * px - qx * pz, qx * py - qy * px];
    return [
        place.readFloatLE(0) + px + 2 * (qw * cx + qy * cz - qz * cy),
        place.readFloatLE(4) + py + 2 * (qw * cy + qz * cx - qx * cz),
        place.readFloatLE(8) + pz + 2 * (qw * cz + qx * cy - qy * cx),
    ];
}

class PlaceReader {
    private readsLeft = MOST_PLACE_READS;
    private readonly linkPiece: Piece;
    private readonly listsPiece: Piece;

    constructor(
        private readonly readMany: ReadMany,
        private readonly offsets: UnityNativeOffsets,
    ) {
        const { gameObject, tree, index, places, parents, transforms } = offsets;
        this.linkPiece = pieceOf([
            [gameObject, POINTER_BYTES],
            [tree, POINTER_BYTES],
            [index, NUMBER_BYTES],
        ]);
        this.listsPiece = pieceOf(
            [places, parents, transforms].map(at => [at, POINTER_BYTES] as const),
        );
    }

    read(objects: readonly bigint[]): UnityPlace[] {
        const looks = objects.map((object): Look => ({
            answer: null,
            object,
            engineHalf: 0n,
            gameObject: 0n,
            components: 0n,
            transform: 0n,
            link: null,
            lists: null,
            path: [],
            places: [],
            seen: NOT_KNOWN,
        }));
        this.findTransforms(looks);
        this.findTrees(looks);
        this.findParents(looks);
        /* all in one go, so what one object's place is made of is read within microseconds */
        this.ask(looks, this.offsets.place.bytes, look =>
            look.path.map(n => ({
                address: this.list(look, 'places') + BigInt(n * this.offsets.place.bytes),
                take: place => look.places.push(place),
            })),
        );
        this.findSeen(looks);
        this.checkUnchanged(looks);
        return looks.map(look => look.answer ?? this.placeOf(look));
    }

    /* Reads for every object still looked at. One whose read fails, or past the call's reads, is
     * answered: not now. */
    private ask(looks: readonly Look[], bytes: number, asksOf: (look: Look) => Ask[]): void {
        const open = looks.filter(look => look.answer === null);
        const asks = open.flatMap(look => asksOf(look).map(ask => ({ look, ...ask })));
        if (asks.length === 0) return;
        if (asks.length > this.readsLeft) {
            for (const look of open) this.end(look, TOO_MANY);
            return;
        }
        this.readsLeft -= asks.length;
        const read = this.readMany(
            asks.map(({ address }) => address),
            bytes,
        );
        asks.forEach(({ look, take, isOptional }, i) => {
            const piece = read[i];
            if (piece) take(piece);
            else if (!isOptional) this.end(look, NO_MEMORY);
        });
    }

    private each(
        looks: readonly Look[],
        address: (look: Look) => bigint,
        bytes: number,
        take: (look: Look, read: Bytes) => void,
    ): void {
        this.ask(looks, bytes, look => [
            { address: address(look), take: read => take(look, read) },
        ]);
    }

    private end(look: Look, why: string): void {
        look.answer = { kind: 'unread', why };
    }

    private findTransforms(looks: readonly Look[]): void {
        const { cachedPointer, gameObject, components, firstComponent } = this.offsets;
        const follow = (
            from: (look: Look) => bigint,
            at: number,
            take: (l: Look, to: bigint) => void,
        ) =>
            this.each(
                looks,
                look => from(look) + BigInt(at),
                POINTER_BYTES,
                (look, read) => take(look, read.readBigUInt64LE()),
            );
        follow(
            l => l.object,
            cachedPointer,
            (l, to) => {
                l.engineHalf = to;
                if (to === 0n) l.answer = { kind: 'destroyed' };
            },
        );
        follow(
            l => l.engineHalf,
            gameObject,
            (l, to) => (l.gameObject = to),
        );
        follow(
            l => l.gameObject,
            components,
            (l, to) => (l.components = to),
        );
        follow(
            l => l.components,
            firstComponent,
            (l, to) => (l.transform = to),
        );
    }

    private readLinks(looks: readonly Look[], take: (look: Look, read: Bytes) => void): void {
        const { start, bytes } = this.linkPiece;
        this.each(looks, look => look.transform + BigInt(start), bytes, take);
    }

    private readLists(looks: readonly Look[], take: (look: Look, read: Bytes) => void): void {
        const { start, bytes } = this.listsPiece;
        this.each(looks, look => this.treeOf(look) + BigInt(start), bytes, take);
    }

    private treeOf({ link }: Look): bigint {
        guardNotNull(link, 'the transform was read');
        return link.readBigUInt64LE(this.offsets.tree - this.linkPiece.start);
    }

    private list({ lists }: Look, which: 'places' | 'parents' | 'transforms'): bigint {
        guardNotNull(lists, 'the tree was read');
        return lists.readBigUInt64LE(this.offsets[which] - this.listsPiece.start);
    }

    /* Each step is checked against the engine's own way back: the transform names the GameObject it
     * was found on, and the tree names the transform under its number. */
    private findTrees(looks: readonly Look[]): void {
        const { start } = this.linkPiece;
        this.readLinks(looks, (look, link) => {
            look.link = link;
            if (link.readBigUInt64LE(this.offsets.gameObject - start) !== look.gameObject)
                this.end(look, NOT_ON_AN_OBJECT);
            look.path.push(link.readUInt32LE(this.offsets.index - start));
        });
        this.readLists(looks, (look, lists) => (look.lists = lists));
        this.each(
            looks,
            look => this.list(look, 'transforms') + BigInt((look.path[0] ?? 0) * POINTER_BYTES),
            POINTER_BYTES,
            (look, read) => {
                if (read.readBigUInt64LE() !== look.transform) this.end(look, CHANGED);
            },
        );
    }

    private parentAt(look: Look, n: number): bigint {
        return this.list(look, 'parents') + BigInt(n * NUMBER_BYTES);
    }

    private findParents(looks: readonly Look[]): void {
        for (let climbing = looks; climbing.some(look => look.answer === null);) {
            const next: Look[] = [];
            this.each(
                climbing,
                look => this.parentAt(look, look.path.at(-1) ?? 0),
                NUMBER_BYTES,
                (look, read) => {
                    const parent = read.readInt32LE();
                    if (parent < 0) return;
                    if (look.path.includes(parent) || look.path.length > MOST_PLACE_PARENTS)
                        return this.end(look, NO_END);
                    look.path.push(parent);
                    next.push(look);
                },
            );
            climbing = next;
        }
    }

    /* Before the way there is checked, so an object destroyed meanwhile isn't believed. No place is
     * given up for it: a read that fails, or that the call has none left for, leaves `unknown`. */
    private findSeen(looks: readonly Look[]): void {
        const { seen } = this.offsets;
        const open = looks.filter(look => look.answer === null);
        const toCheck = open.reduce((sum, { path }) => sum + path.length + CHECK_READS, 0);
        if (!seen || open.length * SEEN_READS + toCheck > this.readsLeft) return;
        const kinds = new Map<Look, bigint>();
        const optional = (address: bigint, take: Ask['take']): Ask => ({
            address,
            take,
            isOptional: true,
        });
        this.ask(open, POINTER_BYTES, look => [
            optional(look.engineHalf, read => {
                const kind = read.readBigUInt64LE();
                kinds.set(look, kind);
                if (!seen.renderers.some(r => BigInt(r) === kind))
                    look.seen = { ...look.seen, renderer: 'none' };
            }),
        ]);
        this.ask(open, 1, look => [
            optional(look.gameObject + BigInt(seen.active), read => {
                look.seen = { ...look.seen, active: switchOf(read.readUInt8()) };
            }),
            ...(kinds.has(look) && look.seen.renderer !== 'none'
                ? [
                      optional(look.engineHalf + BigInt(seen.enabled), read => {
                          look.seen = { ...look.seen, renderer: switchOf(read.readUInt8()) };
                      }),
                  ]
                : []),
        ]);
        const sprites = open.filter(look => kinds.get(look) === BigInt(seen.sprite.kind));
        this.ask(sprites, NUMBER_BYTES, look => [
            optional(look.engineHalf + BigInt(seen.sprite.alpha), read => {
                const alpha = read.readFloatLE();
                if (Number.isFinite(alpha)) look.seen = { ...look.seen, alpha };
            }),
        ]);
    }

    /* the way there once more: what the places were read by still holds */
    private checkUnchanged(looks: readonly Look[]): void {
        const { cachedPointer } = this.offsets;
        const check = (look: Look, isUnchanged: boolean) => {
            if (!isUnchanged) this.end(look, CHANGED);
        };
        this.ask(looks, NUMBER_BYTES, look =>
            look.path.map((n, i) => ({
                address: this.parentAt(look, n),
                take: read => {
                    const [parent, was] = [read.readInt32LE(), look.path[i + 1]];
                    check(look, was === undefined ? parent < 0 : parent === was);
                },
            })),
        );
        this.readLists(looks, (look, lists) => check(look, isSame(look.lists, lists)));
        this.readLinks(looks, (look, link) => check(look, isSame(look.link, link)));
        this.each(
            looks,
            look => look.object + BigInt(cachedPointer),
            POINTER_BYTES,
            (look, read) => check(look, read.readBigUInt64LE() === look.engineHalf),
        );
    }

    private placeOf({ path, places, seen }: Look): UnityPlace {
        const [own, ...parents] = places;
        guard(own && places.length === path.length, 'every place on the way was read');
        const point = parents.reduce<Triple>(
            (at, parent) => toParent(at, parent, this.offsets.place),
            [own.readFloatLE(0), own.readFloatLE(4), own.readFloatLE(8)],
        );
        return point.every(Number.isFinite)
            ? { kind: 'at', at: point, seen }
            : { kind: 'unread', why: NO_NUMBER };
    }
}

/**
 * Where each object stands and whether it can be seen, by its managed address: a component (a
 * script, an enemy, a renderer), not a GameObject. `native` is `MonoFound.native`. One object that
 * can't be told now is `unread`, and says nothing of the others; call `memory.refreshMappings()`
 * then, as for any pointer you follow. Past `MOST_PLACE_READS` every object left is `unread`, not
 * only the last ones. Ask for all of a poll's objects in one call: it is about `16 + parents`
 * crossings of the sandbox however many there are.
 */
export function readUnityPlaces(
    memory: { readonly readMany?: ReadMany | undefined },
    native: UnityNative | undefined,
    objects: readonly bigint[],
): UnityPlaces {
    if (!native || !memory.readMany)
        return {
            kind: 'refused',
            reason: 'this GameSlate reads no places in a Unity game: update it',
        };
    if (native.kind === 'refused') return native;
    return { kind: 'read', places: new PlaceReader(memory.readMany, native.offsets).read(objects) };
}
