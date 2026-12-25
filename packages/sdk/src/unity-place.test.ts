import { describe, expect, it } from 'vitest';
import {
    Bytes,
    guard,
    guardNotNull,
    MonoAnswerSchema,
    monoAnswerJson,
    MOST_PLACE_PARENTS,
    MOST_PLACE_READS,
    readUnityPlaces,
    type MonoFound,
    type UnityNative,
    type UnityNativeOffsets,
    type UnityPlace,
    type UnitySeen,
} from './index.js';

/* made-up offsets, each its own, so one taken for another is seen */
const offsets: UnityNativeOffsets = {
    cachedPointer: 0x10,
    gameObject: 0x18,
    components: 0x28,
    firstComponent: 0x08,
    tree: 0x38,
    index: 0x4c,
    places: 0x08,
    parents: 0x18,
    transforms: 0x30,
    place: { bytes: 0x40, rotation: 0x14, scale: 0x2c },
};
const native: UnityNative = { kind: 'known', offsets };
const [MESH, SPRITE] = [0x24_5000, 0x24_6000];
const seen = {
    active: 0x51,
    enabled: 0x52,
    renderers: [MESH, SPRITE],
    sprite: { kind: SPRITE, alpha: 0x54 },
};
const seeing: UnityNative = { kind: 'known', offsets: { ...offsets, seen } };

interface Own {
    at: [number, number, number];
    /** a quaternion: x, y, z, w */
    turn?: [number, number, number, number];
    scale?: [number, number, number];
}
/** a quarter turn about z: x goes to y */
const QUARTER: [number, number, number, number] = [0, 0, Math.SQRT1_2, Math.SQRT1_2];

/** Unity's memory, made up: a component on a GameObject of its own for each transform. */
class FakeUnity {
    private readonly bytes = new Map<bigint, number>();
    private next = 0x7f00_0000_0000n;
    reads = 0;
    calls = 0;
    /** runs before read number `n` (from 0); true makes that read fail */
    beforeRead: (n: number) => boolean = () => false;

    readMany = (addresses: readonly bigint[], length: number): Array<Bytes | null> => {
        this.calls++;
        return addresses.map(address => {
            if (this.beforeRead(this.reads++)) return null;
            const read = Array.from({ length }, (_, i) => this.bytes.get(address + BigInt(i)));
            return read.includes(undefined) ? null : new Bytes(Uint8Array.from(read, b => b ?? 0));
        });
    };

    alloc(length: number): bigint {
        const at = this.next;
        this.next += BigInt(length + 64);
        for (let i = 0; i < length; i++) this.bytes.set(at + BigInt(i), 0);
        return at;
    }
    private put(at: bigint, write: (view: DataView) => void, length: number): void {
        const view = new DataView(new ArrayBuffer(length));
        write(view);
        for (let i = 0; i < length; i++) this.bytes.set(at + BigInt(i), view.getUint8(i));
    }
    pointer = (at: bigint, to: bigint) => this.put(at, v => v.setBigUint64(0, to, true), 8);
    number = (at: bigint, n: number) => this.put(at, v => v.setInt32(0, n, true), 4);
    byte = (at: bigint, n: number) => this.put(at, v => v.setUint8(0, n), 1);
    float = (at: bigint, n: number) => this.put(at, v => v.setFloat32(0, n, true), 4);

    /** A tree of `room` places; `parents[n]` is the parent of number `n`, below 0 for none. */
    tree(owns: readonly Own[], parents: readonly number[], room = owns.length) {
        const tree = this.alloc(0x80);
        const [places, list] = [this.alloc(room * offsets.place.bytes), this.alloc(room * 4)];
        const transforms = this.alloc(room * 8);
        this.pointer(tree + BigInt(offsets.places), places);
        this.pointer(tree + BigInt(offsets.parents), list);
        this.pointer(tree + BigInt(offsets.transforms), transforms);
        const objects = owns.map((own, n) => {
            const at = places + BigInt(n * offsets.place.bytes);
            this.place(at, own);
            this.number(list + BigInt(n * 4), parents[n] ?? -1);
            const [object, half, thing] = [this.alloc(0x20), this.alloc(0x60), this.alloc(0x60)];
            const [components, transform] = [this.alloc(0x20), this.alloc(0x60)];
            this.pointer(object + BigInt(offsets.cachedPointer), half);
            this.pointer(half + BigInt(offsets.gameObject), thing);
            this.pointer(thing + BigInt(offsets.components), components);
            this.pointer(components + BigInt(offsets.firstComponent), transform);
            this.pointer(transform + BigInt(offsets.gameObject), thing);
            this.pointer(transform + BigInt(offsets.tree), tree);
            this.number(transform + BigInt(offsets.index), n);
            this.pointer(transforms + BigInt(n * 8), transform);
            return { object, half, thing, transform, at };
        });
        return { tree, places, list, transforms, objects };
    }
    place(at: bigint, { at: own, turn = [0, 0, 0, 1], scale = [1, 1, 1] }: Own): void {
        const { rotation, scale: scaleAt } = offsets.place;
        const parts: Array<[number, readonly number[]]> = [
            [0, own],
            [rotation, turn],
            [scaleAt, scale],
        ];
        for (const [from, numbers] of parts)
            numbers.forEach((n, i) => this.float(at + BigInt(from + i * 4), n));
    }
}

function placesOf(
    unity: FakeUnity,
    objects: readonly bigint[],
    engine = native,
): readonly UnityPlace[] {
    const answer = readUnityPlaces(unity, engine, objects);
    guard(answer.kind === 'read', 'a known engine is read');
    return answer.places;
}
/* to a thousandth: the game keeps 32-bit numbers */
const rounded = (place: UnityPlace | undefined) =>
    place?.kind === 'at' ? place.at.map(n => Math.round(n * 1000) / 1000 + 0) : place;

/* a child of a turned, stretched parent, which is a child of another; and a stray */
const FAMILY: Own[] = [
    { at: [1, 2, 3], turn: [9, 9, 9, 9], scale: [9, 9, 9] },
    { at: [10, 20, 30], turn: QUARTER, scale: [2, 3, -1] },
    { at: [100, 0, -5], turn: QUARTER, scale: [2, 2, 2] },
    { at: [7, 8, 9] },
];
/* a parent's number may be below its child's or above */
const PARENTS = [2, -1, 1, -1];
/* number 0 in 2: scaled (2, 4, 6), turned (-4, 2, 6), moved (96, 2, 1). In 1: scaled (192, 6, -1),
 * turned (-6, 192, -1), moved (4, 212, 29) */
const RIGHT = [
    [4, 212, 29],
    [10, 20, 30],
    /* scaled (200, 0, 5), turned (0, 200, 5), moved */
    [10, 220, 35],
    [7, 8, 9],
];

describe('MONO-20: where an object stands', () => {
    it('is its own place through each parent: scaled, turned, moved', () => {
        const unity = new FakeUnity();
        const { objects } = unity.tree(FAMILY, PARENTS);
        expect(
            placesOf(
                unity,
                objects.map(o => o.object),
            ).map(rounded),
        ).toEqual(RIGHT);
    });

    it('turns about every axis', () => {
        /* a third of a turn about (1, 1, 1): x to y, y to z, z to x */
        const unity = new FakeUnity();
        const owns: Own[] = [{ at: [1, 2, 3] }, { at: [0, 0, 0], turn: [0.5, 0.5, 0.5, 0.5] }];
        const { objects } = unity.tree(owns, [1, -1]);
        expect(rounded(placesOf(unity, [objects[0]?.object ?? 0n])[0])).toEqual([3, 1, 2]);
    });

    it('is answered for every object asked, in order, twice for one asked twice', () => {
        const unity = new FakeUnity();
        const { objects } = unity.tree(FAMILY, PARENTS);
        const other = unity.tree([{ at: [-1, -2, -3] }], [-1]);
        const [a, , c] = objects.map(o => o.object);
        const asked = [c, other.objects[0]?.object, a, c].map(o => o ?? 0n);
        expect(placesOf(unity, asked).map(rounded)).toEqual([
            RIGHT[2],
            [-1, -2, -3],
            RIGHT[0],
            RIGHT[2],
        ]);
        expect(placesOf(unity, [])).toEqual([]);
    });
});

describe('MONO-21: never a wrong place', () => {
    const setUp = () => {
        const unity = new FakeUnity();
        const family = unity.tree(FAMILY, PARENTS, 6);
        const [child, , middle, stray] = family.objects;
        guard(child && middle && stray, 'the family is there');
        return { unity, ...family, child, middle, stray };
    };

    it('says a destroyed object is destroyed, and tells the others', () => {
        const { unity, child, stray } = setUp();
        unity.pointer(child.object + BigInt(offsets.cachedPointer), 0n);
        const places = placesOf(unity, [child.object, stray.object]);
        expect(places.map(rounded)).toEqual([{ kind: 'destroyed' }, RIGHT[3]]);
    });

    it('whichever read fails, that object is unread and the other is right', () => {
        const { unity, child, stray } = setUp();
        const asked = [child.object, stray.object];
        placesOf(unity, asked);
        const all = unity.reads;
        expect(all).toBeGreaterThan(20);
        const failed = [0, 0];
        for (let n = 0; n < all; n++) {
            unity.reads = 0;
            unity.beforeRead = read => read === n;
            const places = placesOf(unity, asked).map(rounded);
            const which = places.findIndex(p => !Array.isArray(p));
            expect(which, `read ${n}`).toBeGreaterThanOrEqual(0);
            expect(places[which]).toEqual({
                kind: 'unread',
                why: "memory that can't be read now",
            });
            expect(places[1 - which]).toEqual([RIGHT[0], RIGHT[3]][1 - which]);
            failed[which] = (failed[which] ?? 0) + 1;
        }
        expect(Math.min(...failed)).toBeGreaterThan(5);
    });

    /* each done at once, between any two reads */
    type Scene = ReturnType<typeof setUp>;
    const CHANGES: Array<[string, (s: Scene) => void, after: unknown]> = [
        [
            'is destroyed',
            ({ unity, child }) => unity.pointer(child.object + BigInt(offsets.cachedPointer), 0n),
            { kind: 'destroyed' },
        ],
        [
            'is given another parent',
            ({ unity, child, list }) => {
                unity.place(child.at, { at: [0, 0, 50] });
                unity.number(list, 3);
            },
            [7, 8, 59],
        ],
        [
            'loses its parent',
            ({ unity, child, list }) => {
                unity.place(child.at, { at: [5, 5, 5] });
                unity.number(list, -1);
            },
            [5, 5, 5],
        ],
        [
            'has its parent put in another',
            ({ unity, list, middle }) => {
                unity.place(middle.at, { at: [0, 0, 0] });
                unity.number(list + 8n, 3);
            },
            [8, 10, 12],
        ],
        [
            'gets another number, and its old one goes to another',
            ({ unity, child, places, list, transforms, stray }) => {
                const index = BigInt(offsets.index);
                unity.place(places + BigInt(4 * offsets.place.bytes), { at: [0, 1, 0] });
                unity.number(list + 16n, -1);
                unity.pointer(transforms + 32n, child.transform);
                unity.number(child.transform + index, 4);
                unity.place(child.at, { at: [-9, -9, -9] });
                unity.pointer(transforms, stray.transform);
                unity.number(stray.transform + index, 0);
            },
            [0, 1, 0],
        ],
        [
            'moves to a tree of its own, and the old one is wrecked',
            ({ unity, child, tree, places, list }) => {
                const made = unity.tree([{ at: [3, 3, 3] }], [-1]);
                unity.pointer(made.transforms, child.transform);
                unity.pointer(child.transform + BigInt(offsets.tree), made.tree);
                unity.number(child.transform + BigInt(offsets.index), 0);
                unity.place(places, { at: [-9, -9, -9] });
                unity.number(list, -1);
                unity.pointer(tree + BigInt(offsets.places), 0xdeadn);
            },
            [3, 3, 3],
        ],
        [
            'has its tree moved to a bigger one',
            ({ unity, tree, places }) => {
                const bigger = unity.alloc(12 * offsets.place.bytes);
                FAMILY.forEach((own, n) =>
                    unity.place(bigger + BigInt(n * offsets.place.bytes), own),
                );
                unity.pointer(tree + BigInt(offsets.places), bigger);
                FAMILY.forEach((_, n) =>
                    unity.place(places + BigInt(n * offsets.place.bytes), { at: [-9, -9, -9] }),
                );
            },
            RIGHT[0],
        ],
    ];

    it.each(CHANGES)(
        'an object that %s meanwhile is where it was, where it is, or unread',
        (_, change, after) => {
            const first = setUp();
            placesOf(first.unity, [first.child.object]);
            const all = first.unity.reads;
            const said = new Set<string>();
            for (let n = 0; n <= all; n++) {
                const scene = setUp();
                scene.unity.beforeRead = read => {
                    if (read === n) change(scene);
                    return false;
                };
                if (n === all) change(scene);
                const [place] = placesOf(scene.unity, [scene.child.object]).map(rounded);
                guardNotNull(place, 'one object, one answer');
                const isUnread = !Array.isArray(place) && place.kind === 'unread';
                const allowed = [RIGHT[0], after, ...(isUnread ? [place] : [])];
                expect(allowed, `before read ${n}`).toContainEqual(place);
                said.add(JSON.stringify(place));
            }
            /* the change was seen before, during and after */
            expect(said.has(JSON.stringify(after))).toBe(true);
            expect([...said].some(s => s.includes('unread'))).toBe(true);
        },
    );

    it('takes no GameObject, and no transform the tree has another of under its number', () => {
        const { unity, child, stray, transforms } = setUp();
        const asGameObject = unity.alloc(0x20);
        unity.pointer(asGameObject + BigInt(offsets.cachedPointer), child.thing);
        unity.pointer(transforms, stray.transform);
        const places = placesOf(unity, [asGameObject, child.object, stray.object]);
        expect(places.map(p => p.kind)).toEqual(['unread', 'unread', 'at']);
        unity.pointer(child.transform + BigInt(offsets.gameObject), stray.thing);
        expect(placesOf(unity, [child.object])[0]).toEqual({
            kind: 'unread',
            why: 'no component of a GameObject',
        });
    });

    it.each([NaN, Infinity])('a place of %d is unread', value => {
        for (const part of [0, offsets.place.rotation, offsets.place.scale + 8]) {
            const { unity, child, middle, stray } = setUp();
            unity.float(middle.at + BigInt(part), value);
            const places = placesOf(unity, [child.object, stray.object]);
            expect(places[0]).toEqual({ kind: 'unread', why: 'a place that is no number' });
            expect(rounded(places[1])).toEqual(RIGHT[3]);
        }
    });
});

describe('MONO-22: a call ends', () => {
    const chain = (length: number) => {
        const unity = new FakeUnity();
        const owns = Array.from({ length }, (): Own => ({ at: [1, 0, 0] }));
        const { list, objects } = unity.tree(
            owns,
            owns.map((_, n) => n - 1),
        );
        return {
            unity,
            list,
            deepest: objects.at(-1)?.object ?? 0n,
            outermost: objects[0]?.object ?? 0n,
        };
    };
    const NO_END = { kind: 'unread', why: 'parents that do not end' };

    it('reads as deep as the limit, and no deeper', () => {
        const most = chain(MOST_PLACE_PARENTS + 1);
        expect(rounded(placesOf(most.unity, [most.deepest])[0])).toEqual([33, 0, 0]);
        const deeper = chain(MOST_PLACE_PARENTS + 2);
        const places = placesOf(deeper.unity, [deeper.deepest, deeper.outermost]);
        expect(places.map(rounded)).toEqual([NO_END, [1, 0, 0]]);
    });

    it('leaves parents that go round at once', () => {
        const { unity, list, deepest } = chain(4);
        unity.number(list, 2);
        expect(placesOf(unity, [deepest])).toEqual([NO_END]);
        expect(unity.reads).toBeLessThan(15);
    });

    it('reads 40 objects three parents deep well inside its reads, in a few crossings', () => {
        const { unity, deepest } = chain(4);
        const places = placesOf(
            unity,
            Array.from({ length: 40 }, () => deepest),
        );
        expect(new Set(places.map(p => JSON.stringify(rounded(p))))).toEqual(new Set(['[4,0,0]']));
        expect([unity.reads, unity.calls]).toEqual([40 * 22, 16]);
    });

    it('stops at its reads, and says to ask for fewer', () => {
        const { unity, deepest } = chain(4);
        const places = placesOf(
            unity,
            Array.from({ length: 300 }, () => deepest),
        );
        expect(new Set(places.map(p => JSON.stringify(p)))).toEqual(
            new Set([
                JSON.stringify({
                    kind: 'unread',
                    why: 'too many reads for one call: ask for fewer objects',
                }),
            ]),
        );
        expect(unity.reads).toBeLessThanOrEqual(MOST_PLACE_READS);
    });
});

/* a sprite, a mesh and a script, all of one tree: the first word of each says which it is */
function setUpSeen() {
    const unity = new FakeUnity();
    const { objects } = unity.tree(FAMILY, PARENTS);
    const [sprite, mesh, script] = objects;
    guard(sprite && mesh && script, 'the family is there');
    const kinds = [
        [sprite, SPRITE],
        [mesh, MESH],
        [script, 0x99_9999],
    ] as const;
    for (const [{ half, thing }, kind] of kinds) {
        unity.pointer(half, BigInt(kind));
        unity.byte(thing + BigInt(seen.active), 1);
        unity.byte(half + BigInt(seen.enabled), 1);
        unity.float(half + BigInt(seen.sprite.alpha), 0.25);
    }
    return { unity, sprite, mesh, script, asked: [sprite, mesh, script].map(o => o.object) };
}
const seenOf = (places: readonly UnityPlace[]) =>
    places.map(place => (place.kind === 'at' ? place.seen : place));
const NOT_KNOWN: UnitySeen = { active: 'unknown', renderer: 'unknown', alpha: null };
const ALL_ON: UnitySeen[] = [
    { active: 'on', renderer: 'on', alpha: 0.25 },
    { active: 'on', renderer: 'on', alpha: null },
    { active: 'on', renderer: 'none', alpha: null },
];

describe('MONO-23: whether an object can be seen', () => {
    it('says whether it is switched on, whether a renderer is enabled, and how clear a sprite is', () => {
        const { unity, sprite, mesh, script, asked } = setUpSeen();
        const places = placesOf(unity, asked, seeing);
        expect(seenOf(places)).toEqual(ALL_ON);
        expect(places.map(rounded)).toEqual(RIGHT.slice(0, 3));
        unity.byte(sprite.thing + BigInt(seen.active), 0);
        unity.float(sprite.half + BigInt(seen.sprite.alpha), 0);
        unity.byte(mesh.half + BigInt(seen.enabled), 0);
        unity.byte(script.thing + BigInt(seen.active), 0);
        expect(seenOf(placesOf(unity, asked, seeing))).toEqual([
            { active: 'off', renderer: 'on', alpha: 0 },
            { active: 'on', renderer: 'off', alpha: null },
            { active: 'off', renderer: 'none', alpha: null },
        ]);
    });
});

describe('MONO-24: seen or not is never guessed', () => {
    it('is unknown on a core that says nothing of it, and the place is told', () => {
        const { unity, asked } = setUpSeen();
        const places = placesOf(unity, asked);
        expect(seenOf(places)).toEqual([NOT_KNOWN, NOT_KNOWN, NOT_KNOWN]);
        expect(places.map(rounded)).toEqual(RIGHT.slice(0, 3));
    });

    it.each([0xff, 2, 0x80])('a byte of %d is no answer', byte => {
        const { unity, sprite, asked } = setUpSeen();
        unity.byte(sprite.thing + BigInt(seen.active), byte);
        unity.byte(sprite.half + BigInt(seen.enabled), byte);
        expect(seenOf(placesOf(unity, asked, seeing))).toEqual([
            { ...NOT_KNOWN, alpha: 0.25 },
            ...ALL_ON.slice(1),
        ]);
    });

    it.each([NaN, Infinity])('an alpha of %d is no answer', alpha => {
        const { unity, sprite, asked } = setUpSeen();
        unity.float(sprite.half + BigInt(seen.sprite.alpha), alpha);
        expect(seenOf(placesOf(unity, asked, seeing))[0]).toEqual({ ...ALL_ON[0], alpha: null });
    });

    it('whichever read fails, what it told is unknown or the object unread, and the rest is right', () => {
        const { unity, sprite, script } = setUpSeen();
        const asked = [sprite.object, script.object];
        const right = [ALL_ON[0], ALL_ON[2]];
        placesOf(unity, asked, seeing);
        const all = unity.reads;
        const said = new Set<string>();
        for (let n = 0; n < all; n++) {
            unity.reads = 0;
            unity.beforeRead = read => read === n;
            const places = placesOf(unity, asked, seeing);
            const wrong = seenOf(places).flatMap((s, i) =>
                JSON.stringify(s) === JSON.stringify(right[i]) ? [] : [`${i} ${JSON.stringify(s)}`],
            );
            expect(wrong, `read ${n}`).toHaveLength(1);
            said.add(wrong[0] ?? '');
            const stands = places.map((p, i) => (p.kind === 'at' ? rounded(p) : RIGHT[i * 2]));
            expect(stands).toEqual([RIGHT[0], RIGHT[2]]);
        }
        const unread = { kind: 'unread', why: "memory that can't be read now" };
        const lost: Array<[number, unknown]> = [
            [0, unread],
            [0, { ...ALL_ON[0], active: 'unknown' }],
            [0, { ...ALL_ON[0], renderer: 'unknown' }],
            [0, { ...ALL_ON[0], alpha: null }],
            [0, { ...ALL_ON[0], renderer: 'unknown', alpha: null }],
            [1, unread],
            [1, { ...ALL_ON[2], active: 'unknown' }],
            [1, { ...ALL_ON[2], renderer: 'unknown' }],
        ];
        expect([...said].sort()).toEqual(lost.map(([i, s]) => `${i} ${JSON.stringify(s)}`).sort());
    });

    it('is not told of an object destroyed while it was read', () => {
        const { unity, sprite, asked } = setUpSeen();
        let isGone = false;
        const { readMany } = unity;
        unity.readMany = (addresses, length) => {
            if (length === 1 && !isGone) {
                isGone = true;
                unity.pointer(sprite.object + BigInt(offsets.cachedPointer), 0n);
                unity.byte(sprite.half + BigInt(seen.enabled), 0);
            }
            return readMany(addresses, length);
        };
        const places = placesOf(unity, asked, seeing);
        expect(isGone).toBe(true);
        expect(places[0]?.kind).toBe('unread');
        expect(seenOf(places).slice(1)).toEqual(ALL_ON.slice(1));
    });
});

describe('MONO-25: what telling it costs', () => {
    it('is at most four reads an object and three crossings a call', () => {
        const { unity, sprite, script } = setUpSeen();
        const cost = (object: bigint, engine: UnityNative) => {
            [unity.reads, unity.calls] = [0, 0];
            placesOf(
                unity,
                Array.from({ length: 40 }, () => object),
                engine,
            );
            return [unity.reads, unity.calls] as const;
        };
        for (const [object, reads, calls] of [
            [sprite.object, 4, 3],
            [script.object, 2, 2],
        ] as const) {
            const [before, after] = [cost(object, native), cost(object, seeing)];
            expect([after[0] - before[0], after[1] - before[1]]).toEqual([reads * 40, calls]);
        }
    });

    it('costs no place: past the reads what is seen is unknown', () => {
        const { unity, sprite } = setUpSeen();
        /* number 0 has two parents: 19 reads for its place, 4 for the rest */
        const most = Math.floor(MOST_PLACE_READS / 19);
        const ask = (count: number) =>
            placesOf(
                unity,
                Array.from({ length: count }, () => sprite.object),
                seeing,
            );
        const all = ask(most);
        expect(new Set(all.map(p => JSON.stringify(rounded(p)))).size).toBe(1);
        expect(rounded(all[0])).toEqual(RIGHT[0]);
        expect(seenOf(all)[0]).toEqual(NOT_KNOWN);
        expect(seenOf(ask(Math.floor(MOST_PLACE_READS / 23)))[0]).toEqual(ALL_ON[0]);
    });
});

describe('MONO-18: an engine the core has no layout for', () => {
    const { readMany } = new FakeUnity();

    it('is refused with the reason, and nothing is read', () => {
        const refused: UnityNative = { kind: 'refused', reason: 'not this one' };
        const unity = new FakeUnity();
        expect(readUnityPlaces(unity, refused, [1n])).toEqual(refused);
        expect(unity.reads).toBe(0);
    });

    it('is refused on a GameSlate that says nothing of it, or reads one address at a time', () => {
        for (const answer of [
            readUnityPlaces({ readMany }, undefined, [1n]),
            readUnityPlaces({}, native, [1n]),
        ])
            expect(answer).toEqual({
                kind: 'refused',
                reason: expect.stringContaining('update it') as string,
            });
    });

    it('reaches the plugin whole, known or refused', () => {
        const objects = { stringLength: 16, stringChars: 20, arrayLength: 24, arrayItems: 32 };
        for (const said of [
            native,
            seeing,
            { kind: 'refused', reason: 'no' } as const,
            undefined,
        ]) {
            const found: MonoFound = { kind: 'found', classes: {}, objects, native: said };
            expect(MonoAnswerSchema.parse(JSON.parse(monoAnswerJson(found)))).toEqual(found);
        }
    });
});
