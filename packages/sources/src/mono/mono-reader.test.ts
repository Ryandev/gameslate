import { guard, guardNotNull, MONO_LIMITS, type MonoAnswer, type MonoQuery } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { LoadedBuild } from '../elf.js';
import { loadedBuildId } from '../loaded-build.js';
import { fakePeImage } from '../testing/fake-pe.js';
import { MONO_LAYOUTS, UNITY_6000_0_STRUCTS, type MonoLayout } from './mono-layouts.js';
import { MonoReader, MS_A_CALL, READS_A_CALL } from './mono-reader.js';
import { FakeMono } from './testing/fake-mono.js';

const [first, windows, oldWindows] = MONO_LAYOUTS;
guardNotNull(first, 'no layout to test with');
const old: MonoLayout = first;
guardNotNull(windows, 'no Windows layout to test with');
guardNotNull(oldWindows, 'no layout of the older Mono for Windows to test with');

/* Unity 6's, with a made-up build id and place of the list: only the game's own library has those */
const newer: MonoLayout = {
    ...UNITY_6000_0_STRUCTS,
    unity: '6000.0',
    library: 'libmonobdwgc-2.0.so',
    identity: { file: 'UnityPlayer.so', buildId: 'aa'.repeat(20) },
    assemblyList: 0x5000,
};

const BOTH: Array<[string, MonoLayout]> = [
    ['the older', old],
    ['the newer', newer],
    ["Windows'", windows],
    ["the older one's for Windows", oldWindows],
];

/* one clock reading for ever, so only the reads count */
const still = () => 0;
const readerOf = (mono: FakeMono) => new MonoReader(mono, { layouts: [mono.layout], now: still });

const QUERY: MonoQuery = {
    hero: {
        assembly: 'Game',
        namespace: 'Play',
        name: 'Hero',
        fields: ['health', 'cachedPtr'],
        statics: ['current'],
    },
    list: { assembly: 'corlib', name: 'List`1', fields: ['_items'] },
};

/* two assemblies; Play.Hero has a parent holding `cachedPtr`, and its own `health` hides another */
function game(layout: MonoLayout = old) {
    const mono = new FakeMono(layout);
    if (layout.identity.file !== layout.library)
        mono.modules.set(layout.identity.file, {
            base: 1n,
            build: { kind: 'id', id: layout.identity.buildId },
        });
    const corlib = mono.assembly('corlib');
    const image = mono.assembly('Game', 3);
    mono.assembly('Other');
    const object = mono.cls(corlib, { name: 'Object', namespace: 'System' });
    mono.cls(corlib, {
        name: 'List`1',
        parent: object,
        fields: [{ name: '_items', offset: 16 }],
    });
    const thing = mono.cls(image, {
        name: 'Thing',
        parent: object,
        fields: [
            { name: 'cachedPtr', offset: 16 },
            { name: 'health', offset: 24 },
        ],
    });
    const heroFields = [
        { name: 'health', offset: 40 },
        { name: 'current', offset: 8, static: true },
        { name: 'MAX', offset: 0, static: true, constant: true },
        { name: 'perThread', offset: 0, static: true, perThread: true },
    ];
    return { mono, corlib, image, object, thing, heroFields };
}

function withHero(layout?: MonoLayout) {
    const g = game(layout);
    const hero = g.mono.cls(g.image, {
        name: 'Hero',
        namespace: 'Play',
        parent: g.thing,
        fields: g.heroFields,
    });
    return { ...g, hero, want: right(g.mono, hero) };
}

/* a class whose parent is a `Holder<…>`, made from the `Holder<T>` Mono lists */
function withInstance(layout: MonoLayout) {
    const { mono, image, object, thing } = game(layout);
    const holder = {
        name: 'Holder`1',
        fields: [
            { name: 'first', offset: 16 },
            { name: 'second', offset: 24 },
        ],
    };
    const madeFrom = mono.cls(image, { ...holder, parent: object });
    const parent = mono.cls(image, { ...holder, parent: thing, madeFrom });
    mono.cls(image, { name: 'Bag', parent, fields: [{ name: 'own', offset: 32 }] });
    return mono;
}
const BAG: MonoQuery = {
    bag: { assembly: 'Game', name: 'Bag', fields: ['own', 'first', 'second'] },
};
const BAG_FOUND = {
    kind: 'found',
    classes: { bag: { fields: { own: 32, first: 16, second: 24 } } },
};

/* these games' engines have no layout: refused, naming the file that holds the engine */
const engineOf = (mono: FakeMono) => {
    const said =
        mono.layout.identity.file === 'UnityPlayer.so'
            ? `UnityPlayer.so: build ${mono.layout.identity.buildId}`
            : `the program: build ${mono.buildId}`;
    return {
        kind: 'refused',
        reason: `GameSlate can't read where things are in this version of Unity (${said})`,
    } as const;
};

const right = (mono: FakeMono, hero: number): MonoAnswer => ({
    kind: 'found',
    classes: {
        hero: {
            fields: { health: 40, cachedPtr: 16 },
            statics: { current: BigInt((mono.staticsAt.get(hero) ?? 0) + 8) },
        },
        list: { fields: { _items: 16 }, statics: {} },
    },
    objects: mono.layout.objects,
    native: engineOf(mono),
});

const heroQuery = (over: Partial<MonoQuery[string]>): MonoQuery => ({
    hero: { assembly: 'Game', namespace: 'Play', name: 'Hero', ...over },
});

describe('MonoReader finds classes and fields', () => {
    it("MONO-07: by assembly, namespace and name, with a parent's fields and the class's own first", () => {
        const { mono, want } = withHero();
        expect(readerOf(mono).find(QUERY)).toEqual(want);
    });

    it('MONO-05: in a library with no build id of its own, named by UnityPlayer.so', () => {
        const g = withHero(newer);
        expect(readerOf(g.mono).find(QUERY)).toEqual(g.want);
    });

    const elsewhere: MonoLayout = {
        ...newer,
        cls: {
            ...newer.cls,
            genericInstance: { kindAt: 0x1b, kind: 3, madeFrom: 0xe8, definition: 8 },
        },
    };
    it.each([...BOTH, ['a', elsewhere]] satisfies typeof BOTH)(
        "MONO-07: in %s Mono, a parent's fields when it is a generic instance",
        (_, layout) => {
            const mono = withInstance(layout);
            expect(readerOf(mono).find(BAG)).toMatchObject(BAG_FOUND);
        },
    );

    it('MONO-07: a nested class is never taken for a top-level one of its name', () => {
        const g = game();
        const nested = {
            name: 'Hero',
            fields: [{ name: 'health', offset: 99 }],
            nestedIn: g.thing,
        };
        g.mono.cls(g.image, nested);
        const reader = readerOf(g.mono);
        const query = { hero: { assembly: 'Game', name: 'Hero', fields: ['health'] } };
        expect(reader.find(query)).toEqual({ kind: 'waiting', for: ['Hero to be used'] });
        g.mono.cls(g.image, { name: 'Hero', fields: [{ name: 'health', offset: 40 }] });
        g.mono.cls(g.image, nested);
        expect(reader.find(query)).toMatchObject({ classes: { hero: { fields: { health: 40 } } } });
    });

    /* a `Snap` at the top, in each of two classes, and one deeper */
    function nested(layout: MonoLayout) {
        const { mono, image } = game(layout);
        const snap = (offset: number, nestedIn?: number) => {
            const fields = [
                { name: 'things', offset },
                { name: 'last', offset, static: true },
            ];
            return mono.cls(image, { name: 'Snap', fields, ...(nestedIn ? { nestedIn } : {}) });
        };
        const outer = (name: string, namespace: string, nestedIn?: number) =>
            mono.cls(image, { name, namespace, ...(nestedIn ? { nestedIn } : {}) });
        const [keeper, other] = [outer('Keeper', 'Play'), outer('Other', 'Play')];
        /* each Snap's own address, by its offset */
        const at = new Map<number, number>();
        at.set(24, snap(24, other));
        const wanted = snap(32, keeper);
        at.set(32, wanted);
        at.set(40, snap(40, outer('Keeper', 'Menu')));
        at.set(48, snap(48, wanted));
        at.set(56, snap(56));
        return { mono, image, keeper, snap, outer, at };
    }
    const snapOf = (name: string, namespace?: string): MonoQuery => ({
        snap: {
            assembly: 'Game',
            name,
            ...(namespace ? { namespace } : {}),
            fields: ['things'],
            statics: ['last'],
        },
    });

    it.each(
        BOTH.flatMap(([which, layout]) =>
            (
                [
                    ['Keeper/Snap', 'Play', 32],
                    ['Other/Snap', 'Play', 24],
                    ['Keeper/Snap', 'Menu', 40],
                    ['Keeper/Snap/Snap', 'Play', 48],
                    ['Snap', undefined, 56],
                ] as const
            ).map(([name, space, offset]) => ({ which, name, space, offset, layout })),
        ),
    )(
        'MONO-17: in $which Mono, $name of $space is itself and no other of its name',
        ({ name, space, offset, layout }) => {
            const { mono, at } = nested(layout);
            const answer = readerOf(mono).find(snapOf(name, space));
            expect(answer).toMatchObject({ classes: { snap: { fields: { things: offset } } } });
            guard(answer.kind === 'found', 'the class is found');
            const base = Number(answer.classes.snap?.statics.last) - offset;
            expect(base).toBe(mono.staticsAt.get(at.get(offset) ?? 0));
        },
    );

    it.each([
        ['Third/Snap', 'Play'],
        ['Keeper/Snap', undefined],
        ['Snap/Snap', undefined],
        ['Keeper/Snap/Snap/Snap', 'Play'],
        ['Snap', 'Play'],
        ['Keeper/Keeper/Snap', 'Play'],
    ])('MONO-17: %s of %s, which there is none of, is waited for', (name, space) => {
        const { mono } = nested(old);
        const full = space ? `${space}.${name}` : name;
        expect(readerOf(mono).find(snapOf(name, space))).toEqual({
            kind: 'waiting',
            for: [`${full} to be used`],
        });
    });

    it('MONO-17: it is waited for and refused as a top-level one is', () => {
        const { mono, image, outer } = nested(old);
        const query = snapOf('Late/Snap', 'Play');
        const reader = readerOf(mono);
        const fields = [
            { name: 'things', offset: 16 },
            { name: 'last', offset: 8, static: true },
        ];
        const late = { name: 'Snap', fields, nestedIn: outer('Late', 'Play'), finished: false };
        const waits = (what: string) =>
            expect(reader.find(query)).toEqual({
                kind: 'waiting',
                for: [`Play.Late/Snap ${what}`],
            });
        waits('to be used');
        const at = mono.cls(image, late);
        waits('to be finished');
        mono.finish(at, fields);
        waits('to be set up');
        mono.setUp(at);
        expect(reader.find(query).kind).toBe('found');
        const wrong = { snap: { assembly: 'Game', name: 'Other/Snap', namespace: 'Play' } };
        expect(reader.find({ snap: { ...wrong.snap, fields: ['gone'] } })).toEqual({
            kind: 'refused',
            reason: 'Play.Other/Snap has no field gone',
        });
    });

    it.each(BOTH)('MONO-17, MONO-12: in %s Mono, whichever read fails', (_, layout) => {
        const query = snapOf('Keeper/Snap/Snap', 'Play');
        const whole = nested(layout).mono;
        const want = readerOf(whole).find(query);
        expect(want.kind).toBe('found');
        for (let bad = 0; bad < whole.reads.length; bad++) {
            const { mono } = nested(layout);
            const reader = readerOf(mono);
            mono.beforeRead = n => n === bad;
            expect(reader.find(query).kind, `read ${bad} failing`).toBe('waiting');
            expect(reader.find(query), `after read ${bad} failed`).toEqual(want);
        }
    });

    it('MONO-17, MONO-12: classes nested in each other end the walk', () => {
        const { mono, keeper, snap } = nested(old);
        const loop = snap(64, keeper);
        mono.write(loop + old.cls.nestedIn, loop, 8);
        const name = Array(20).fill('Snap').join('/');
        expect(readerOf(mono).find(snapOf(name)).kind).toBe('waiting');
    });

    it('MONO-17: a class whose outer one is not listed yet is waited for', () => {
        const { mono, image, snap } = nested(old);
        const hidden = mono.cls(image, { name: 'Hidden', unlisted: true });
        snap(64, hidden);
        const reader = readerOf(mono);
        expect(reader.find(snapOf('Hidden/Snap'))).toEqual({
            kind: 'waiting',
            for: ['Hidden/Snap to be used'],
        });
        expect(reader.find(snapOf('Keeper/Snap', 'Play')).kind).toBe('found');
        /* Mono lists it at its first use: the same reader must not have kept "not there" */
        mono.list(image, hidden);
        expect(reader.find(snapOf('Hidden/Snap'))).toMatchObject({
            kind: 'found',
            classes: { snap: { fields: { things: 64 } } },
        });
    });

    it('MONO-07: a class of the same name in another namespace or assembly is another class', () => {
        const g = game();
        g.mono.cls(g.image, { name: 'Hero', namespace: 'Menu' });
        g.mono.cls(g.corlib, { name: 'Hero', namespace: 'Play' });
        expect(readerOf(g.mono).find(heroQuery({}))).toEqual({
            kind: 'waiting',
            for: ['Play.Hero to be used'],
        });
    });

    it('MONO-10: reads nothing more once found', () => {
        const { mono, want } = withHero();
        const reader = readerOf(mono);
        reader.find(QUERY);
        const [reads, refreshes] = [mono.reads.length, mono.refreshes];
        expect(reader.find(structuredClone(QUERY))).toEqual(want);
        expect([mono.reads.length, mono.refreshes]).toEqual([reads, refreshes]);
    });
});

describe('MONO-08: MonoReader waits', () => {
    it.each(BOTH)(
        'in %s Mono, for the library, an assembly, a class, its making, its statics',
        (_, layout) => {
            const g = game(layout);
            const loaded = g.mono.modules;
            g.mono.modules = new Map();
            const reader = readerOf(g.mono);
            const waits = (what: string) =>
                expect(reader.find(heroQuery({ statics: ['current'], assembly: 'Late' }))).toEqual({
                    kind: 'waiting',
                    for: [what],
                });
            waits("the game to load Unity's Mono");
            g.mono.modules = loaded;
            waits('Late to load');
            const late = g.mono.assembly('Late');
            waits('Play.Hero to be used');
            const hero = g.mono.cls(late, {
                name: 'Hero',
                namespace: 'Play',
                fields: g.heroFields,
                finished: false,
            });
            waits('Play.Hero to be finished');
            g.mono.finish(hero, g.heroFields);
            waits('Play.Hero to be set up');
            g.mono.setUp(hero);
            /* the static itself: a method's address would be found too */
            const statics = { current: BigInt((g.mono.staticsAt.get(hero) ?? 0) + 8) };
            expect(
                reader.find(heroQuery({ statics: ['current'], assembly: 'Late' })),
            ).toMatchObject({
                kind: 'found',
                classes: { hero: { statics } },
            });
            /* memory mapped since the last look is seen: once a look, but not for the last answer */
            expect(g.mono.refreshes).toBe(6);
        },
    );

    it('for a parent that is not finished, naming the class asked for', () => {
        const g = game();
        const parent = g.mono.cls(g.image, {
            name: 'Base',
            fields: [{ name: 'x', offset: 16 }],
            finished: false,
        });
        g.mono.cls(g.image, { name: 'Hero', namespace: 'Play', parent });
        expect(readerOf(g.mono).find(heroQuery({ fields: ['x'] }))).toEqual({
            kind: 'waiting',
            for: ['Play.Hero to be finished'],
        });
    });

    it('naming every class still missing', () => {
        const g = game();
        const query = { ...heroQuery({}), foe: { assembly: 'Game', name: 'Foe' } };
        expect(readerOf(g.mono).find(query)).toEqual({
            kind: 'waiting',
            for: ['Play.Hero to be used', 'Foe to be used'],
        });
    });
});

describe('MonoReader refuses', () => {
    it.each<[string, LoadedBuild, string]>([
        ['another build id', { kind: 'id', id: 'bb'.repeat(20) }, `build ${'bb'.repeat(20)}`],
        ['no build id', { kind: 'none' }, 'no build id'],
    ])('MONO-05, MONO-14: a library with %s, for the session', (_, build, said) => {
        const { mono } = withHero();
        mono.modules.set('libmono.so', { base: 1n, build });
        const reader = readerOf(mono);
        const answer = reader.find(QUERY);
        expect(answer).toMatchObject({ kind: 'refused' });
        expect(answer).toHaveProperty('reason', expect.stringContaining('libmono.so'));
        expect(answer).toHaveProperty('reason', expect.stringContaining(said));
        expect(mono.reads).toEqual([]);
        mono.modules.set('libmono.so', {
            base: 1n,
            build: { kind: 'id', id: old.identity.buildId },
        });
        expect(reader.find(heroQuery({}))).toEqual(answer);
    });

    it("MONO-05: the newer Mono, which has no layout yet, even with the old one's build id", () => {
        const { mono } = withHero();
        mono.modules.clear();
        mono.modules.set('libmonobdwgc-2.0.so', {
            base: 1n,
            build: { kind: 'id', id: old.identity.buildId },
        });
        expect(new MonoReader(mono).find(QUERY)).toHaveProperty(
            'reason',
            expect.stringContaining('libmonobdwgc-2.0.so'),
        );
    });

    it('MONO-05: Unity 6 with any build of its player, since its structs alone are no layout', () => {
        const { mono } = withHero(newer);
        expect(new MonoReader(mono).find(QUERY)).toEqual({
            kind: 'refused',
            reason: `GameSlate can't read this version of Unity's Mono (libmonobdwgc-2.0.so: UnityPlayer.so build ${newer.identity.buildId})`,
        });
        expect(MONO_LAYOUTS.map(l => l.library)).toEqual([
            'libmono.so',
            'mono-2.0-bdwgc.dll',
            'mono.dll',
        ]);
    });

    it.each([
        [{ fields: ['mana'] }, 'Play.Hero has no field mana'],
        [{ statics: ['mana'] }, 'Play.Hero has no static mana of its own'],
        [{ fields: ['current'] }, "Play.Hero's current is a static"],
        [{ statics: ['health'] }, "Play.Hero's health isn't a static"],
        [{ statics: ['MAX'] }, "Play.Hero's MAX is a constant, kept nowhere"],
        [{ statics: ['perThread'] }, "Play.Hero's perThread is kept once per thread"],
    ])('MONO-09, MONO-14: %j, for good', (over, reason) => {
        const { mono } = withHero();
        const reader = readerOf(mono);
        expect(reader.find(heroQuery(over))).toEqual({ kind: 'refused', reason });
        const reads = mono.reads.length;
        expect(reader.find(heroQuery(over))).toEqual({ kind: 'refused', reason });
        expect(mono.reads).toHaveLength(reads);
        /* only that query: another is answered */
        expect(reader.find(QUERY).kind).toBe('found');
    });

    it.each(BOTH)(
        'MONO-09: in %s Mono, a per-thread static looked at before it was marked',
        (_, layout) => {
            const g = game(layout);
            const hero = g.mono.cls(g.image, {
                name: 'Hero',
                namespace: 'Play',
                fields: g.heroFields,
                setUp: false,
            });
            const reader = readerOf(g.mono);
            const query = heroQuery({ statics: ['perThread'] });
            expect(reader.find(query)).toEqual({
                kind: 'waiting',
                for: ['Play.Hero to be set up'],
            });
            g.mono.setUp(hero);
            expect(reader.find(query)).toHaveProperty(
                'reason',
                "Play.Hero's perThread is kept once per thread",
            );
        },
    );

    it('MONO-09: a struct', () => {
        const g = game();
        const parent = g.mono.cls(g.corlib, { name: 'ValueType', namespace: 'System' });
        g.mono.cls(g.image, { name: 'Hero', namespace: 'Play', parent });
        expect(readerOf(g.mono).find(heroQuery({}))).toEqual({
            kind: 'refused',
            reason: 'Play.Hero is a struct',
        });
    });

    it('a ninth different query, still answering the first eight', () => {
        const { mono, want } = withHero();
        const reader = readerOf(mono);
        reader.find(QUERY);
        for (let i = 1; i < MONO_LIMITS.queries; i++)
            expect(reader.find({ [`k${i}`]: { assembly: 'Game', name: 'Thing' } }).kind).toBe(
                'found',
            );
        expect(reader.find(heroQuery({})).kind).toBe('refused');
        expect(reader.find(QUERY)).toEqual(want);
    });
});

describe('MONO-11: one call does so much', () => {
    /* enough classes that the names alone take several calls */
    function big() {
        const g = game();
        for (let i = 0; i < 1500; i++) g.mono.cls(g.image, { name: `C${i}` });
        const hero = g.mono.cls(g.image, {
            name: 'Hero',
            namespace: 'Play',
            parent: g.thing,
            fields: g.heroFields,
        });
        /* rows short enough that each call finishes some */
        g.mono.rebuild(g.image, 211);
        return { ...g, want: right(g.mono, hero) };
    }
    const looking = { kind: 'waiting', for: ['the search to go on (still looking)'] };

    it('stops at its reads, and goes on where it stopped', () => {
        const { mono, want } = big();
        const reader = readerOf(mono);
        const calls: number[] = [];
        let answer: MonoAnswer;
        do {
            const before = mono.reads.length;
            answer = reader.find(QUERY);
            calls.push(mono.reads.length - before);
            expect(answer).toEqual(answer.kind === 'found' ? want : looking);
        } while (answer.kind !== 'found' && calls.length < 20);
        expect(answer).toEqual(want);
        expect(Math.max(...calls)).toBe(READS_A_CALL);
        expect(calls.length).toBeGreaterThan(1);
        /* it went on, not over: hardly more than one search's reads in all */
        const whole = new MonoReader(mono, { layouts: [old], now: still });
        const start = mono.reads.length;
        while (whole.find(QUERY).kind !== 'found');
        expect(calls.length).toBeLessThanOrEqual(
            Math.ceil((mono.reads.length - start) / READS_A_CALL) + 1,
        );
    });

    it('MONO-11: a class not finished is looked at once a call, however many queries name it', () => {
        const fields = [{ name: 'x', offset: 16 }];
        const callOf = (queries: number) => {
            const { mono, image } = game();
            const same = Array.from({ length: 12 }, () =>
                mono.cls(image, { name: '<>c', fields, finished: false }),
            );
            const reader = readerOf(mono);
            const query: MonoQuery = Object.fromEntries(
                Array.from({ length: queries }, (_, i) => [
                    `q${i}`,
                    { assembly: 'Game', name: '<>c', fields: ['x'] },
                ]),
            );
            const before = mono.reads.length;
            const answer = reader.find(query);
            return { mono, reader, same, query, answer, reads: mono.reads.length - before };
        };
        const one = callOf(1);
        const many = callOf(9);
        expect(many.answer).toEqual({
            kind: 'waiting',
            for: Array(9).fill('<>c to be finished'),
        });
        expect(many.reads).toBe(one.reads);
        /* the memo is the call's: a class finished since is seen by the next call (MONO-08) */
        const [last] = many.same.slice(-1);
        guardNotNull(last, 'a class was made');
        many.mono.finish(last, fields);
        many.mono.setUp(last);
        expect(many.reader.find(many.query).kind).toBe('found');
    });

    it('stops at its time, by the clock it is given', () => {
        const { mono, want } = big();
        let ms = 0;
        const reader = new MonoReader(mono, { layouts: [old], now: () => ms });
        mono.beforeRead = () => {
            ms++;
            return false;
        };
        expect(reader.find(QUERY)).toEqual(looking);
        expect(ms).toBe(MS_A_CALL + 1);
        ms = 0;
        mono.beforeRead = () => false;
        let answer = reader.find(QUERY);
        for (let i = 0; i < 20 && answer.kind !== 'found'; i++) answer = reader.find(QUERY);
        expect(answer).toEqual(want);
    });

    it('starts its search again when the class table was rebuilt meanwhile', () => {
        const { mono, image, want } = big();
        const reader = readerOf(mono);
        expect(reader.find(QUERY)).toEqual(looking);
        mono.rebuild(image, 499);
        let answer = reader.find(QUERY);
        for (let i = 0; i < 20 && answer.kind !== 'found'; i++) answer = reader.find(QUERY);
        expect(answer).toEqual(want);
    });
});

describe('MONO-12: MonoReader is never wrong', () => {
    const settle = (reader: MonoReader): MonoAnswer => {
        let answer = reader.find(QUERY);
        for (let i = 0; i < 5 && answer.kind === 'waiting'; i++) answer = reader.find(QUERY);
        return answer;
    };
    const readsOfAll = () => {
        const { mono } = withHero();
        readerOf(mono).find(QUERY);
        return mono.reads.length;
    };

    it('whichever read fails: it waits, then finds the right ones', () => {
        const all = readsOfAll();
        expect(all).toBeGreaterThan(20);
        for (let bad = 0; bad < all; bad++) {
            const { mono, want } = withHero();
            const reader = readerOf(mono);
            mono.beforeRead = n => n === bad;
            expect(reader.find(QUERY), `read ${bad} failing`).toEqual({
                kind: 'waiting',
                for: ["memory that can't be read yet"],
            });
            expect(settle(reader), `after read ${bad} failed`).toEqual(want);
        }
    });

    it("whichever read of a generic instance's fields fails", () => {
        const whole = withInstance(newer);
        readerOf(whole).find(BAG);
        for (let bad = 0; bad < whole.reads.length; bad++) {
            const mono = withInstance(newer);
            const reader = readerOf(mono);
            mono.beforeRead = n => n === bad;
            expect(reader.find(BAG).kind, `read ${bad} failing`).toBe('waiting');
            expect(reader.find(BAG), `after read ${bad} failed`).toMatchObject(BAG_FOUND);
        }
        expect(whole.reads.length).toBeGreaterThan(20);
    });

    it('whichever read the class table is rebuilt under', () => {
        const all = readsOfAll();
        for (let at = 0; at < all; at++) {
            const { mono, image, want } = withHero();
            mono.beforeRead = n => {
                if (n === at) mono.rebuild(image, 11);
                return false;
            };
            const reader = readerOf(mono);
            const first = reader.find(QUERY);
            const allowed = first.kind === 'waiting' ? first : want;
            expect(first, `rebuilt at read ${at}`).toEqual(allowed);
            expect(settle(reader), `after a rebuild at read ${at}`).toEqual(want);
        }
    });

    it.each(BOTH)('in %s Mono, whichever read a class is set up under', (_, layout) => {
        const answers = new Set<string>();
        for (let at = 0; at < 60; at++) {
            const g = game(layout);
            const hero = g.mono.cls(g.image, {
                name: 'Hero',
                namespace: 'Play',
                parent: g.thing,
                fields: g.heroFields,
                setUp: false,
            });
            g.mono.beforeRead = n => {
                if (n === at) g.mono.setUp(hero);
                return false;
            };
            const reader = readerOf(g.mono);
            const first = reader.find(QUERY);
            answers.add(first.kind);
            const allowed = first.kind === 'waiting' ? first : right(g.mono, hero);
            expect(first, `set up at read ${at}`).toEqual(allowed);
            if (!g.mono.staticsAt.has(hero)) g.mono.setUp(hero);
            expect(settle(reader), `after setting up at read ${at}`).toEqual(right(g.mono, hero));
        }
        expect([...answers].sort()).toEqual(['found', 'waiting']);
    });

    it('whichever read a class is finished under', () => {
        for (let at = 0; at < readsOfAll(); at++) {
            const g = game();
            const hero = g.mono.cls(g.image, {
                name: 'Hero',
                namespace: 'Play',
                parent: g.thing,
                finished: false,
            });
            g.mono.beforeRead = n => {
                if (n === at) {
                    g.mono.write(hero + old.cls.fieldCount, g.heroFields.length, 4);
                    g.mono.finish(hero, g.heroFields);
                    g.mono.setUp(hero);
                }
                return false;
            };
            const reader = readerOf(g.mono);
            const first = reader.find(QUERY);
            const allowed = first.kind === 'waiting' ? first : right(g.mono, hero);
            expect(first, `finished at read ${at}`).toEqual(allowed);
            expect(settle(reader), `after finishing at read ${at}`).toEqual(right(g.mono, hero));
        }
    });

    it.each<[string, (g: ReturnType<typeof withHero>) => void]>([
        [
            'an assembly list that loops',
            ({ mono }) => {
                const list = Number(mono.findModule(old.library)?.base) + old.assemblyList;
                const first = mono.pointer(list);
                mono.write(first + 8, first, 8);
            },
        ],
        ['a row that loops', ({ mono, hero }) => mono.write(hero + old.cls.nextInRow, hero, 8)],
        [
            'a class of another assembly in the row',
            ({ mono, hero, corlib }) => mono.write(hero + old.cls.image, corlib, 8),
        ],
        ['a table of no size', ({ mono, image }) => mono.write(image + old.classTable.size, 0, 4)],
        [
            'a table past its bound',
            ({ mono, image }) => mono.write(image + old.classTable.size, 70_000, 4),
        ],
        ['parents that loop', ({ mono, hero }) => mono.write(hero + old.cls.parent, hero, 8)],
        [
            'a field count past its bound',
            ({ mono, hero }) => mono.write(hero + old.cls.fieldCount, 5000, 4),
        ],
        [
            'a finished class with no fields where it counts some',
            ({ mono, hero }) => mono.write(hero + old.cls.fields, 0, 8),
        ],
        [
            'a name that does not end',
            ({ mono, hero }) => {
                const name = mono.alloc(1024);
                for (let i = 0; i < 1024; i++) mono.write(name + i, 65, 1);
                mono.write(hero + old.cls.name, name, 8);
            },
        ],
        ['statics in several domains', ({ mono, hero }) => mono.setUp(hero, { inEach: true })],
        ['more domains than a game has', ({ mono, hero }) => mono.setUp(hero, { domains: 65 })],
        [
            'a field inside the object header',
            ({ mono, hero }) =>
                mono.write(mono.pointer(hero + old.cls.fields) + old.field.offset, 4, 4),
        ],
        ['a pointer no process has', ({ mono, hero }) => mono.write(hero + old.cls.name, -1, 8)],
    ])('%s is waited out, not believed and not refused', (_, wreck) => {
        const g = withHero();
        wreck(g);
        expect(readerOf(g.mono).find(QUERY).kind).toBe('waiting');
    });
});

it('MONO-15: no answer holds a path, or a name the plugin did not give', () => {
    const secret = 'home-user-secret';
    const { mono, image } = withHero();
    mono.assembly(secret);
    mono.cls(image, { name: secret, namespace: secret, fields: [{ name: secret, offset: 16 }] });
    const unknown = withHero().mono;
    unknown.modules.set('libmono.so', { base: 1n, build: { kind: 'id', id: 'cc'.repeat(20) } });
    const answers = [
        readerOf(unknown).find(QUERY),
        readerOf(mono).find(QUERY),
        readerOf(mono).find({ a: { assembly: 'Missing', name: 'A' } }),
        readerOf(mono).find({ a: { assembly: 'Game', name: 'Missing' } }),
        readerOf(mono).find(heroQuery({ fields: ['missing'] })),
    ];
    expect(answers.map(answer => answer.kind)).toEqual([
        'refused',
        'found',
        'waiting',
        'waiting',
        'refused',
    ]);
    for (const answer of answers.filter(({ kind }) => kind !== 'found')) {
        expect(JSON.stringify(answer)).not.toContain('/');
        expect(JSON.stringify(answer)).not.toContain(secret);
    }
});

describe('MONO-12: what a change under a read could make of it', () => {
    it.each(BOTH)(
        'in %s Mono, a per-thread static never has an address, whichever read sets it up',
        (_, layout) => {
            const query = heroQuery({ fields: ['health'], statics: ['perThread'] });
            const refused = {
                kind: 'refused',
                reason: "Play.Hero's perThread is kept once per thread",
            };
            let refusals = 0;
            for (let at = 0; at < 60; at++) {
                const g = game(layout);
                const hero = g.mono.cls(g.image, {
                    name: 'Hero',
                    namespace: 'Play',
                    parent: g.thing,
                    fields: g.heroFields,
                    setUp: false,
                });
                g.mono.beforeRead = n => {
                    if (n === at) g.mono.setUp(hero);
                    return false;
                };
                const first = readerOf(g.mono).find(query);
                const waiting = { kind: 'waiting', for: ['Play.Hero to be set up'] };
                expect([refused, waiting], `set up at read ${at}`).toContainEqual(first);
                if (first.kind === 'refused') refusals++;
            }
            expect(refusals).toBeGreaterThan(20);
        },
    );

    it('a table rebuilt while its rows are read is looked at again, though the old one stands', () => {
        const { mono, image, want } = withHero();
        const rows = mono.pointer(image + old.classTable.rows);
        let isRebuilt = false;
        mono.beforeRead = (_, at) => {
            if (at === rows && !isRebuilt) {
                isRebuilt = true;
                mono.rebuild(image, 11, false);
            }
            return false;
        };
        const reader = readerOf(mono);
        expect(reader.find(QUERY)).toEqual({
            kind: 'waiting',
            for: ['the class table to settle'],
        });
        expect(reader.find(QUERY)).toEqual(want);
    });

    it('a name at the end of the last page there is, is read', () => {
        const g = game();
        const end = 0x5000_0000 + 4096;
        [...'Edge'].forEach((c, i) => g.mono.write(end - 5 + i, c.charCodeAt(0), 1));
        const edge = g.mono.cls(g.image, { name: 'x' });
        g.mono.write(edge + old.cls.name, end - 5, 8);
        expect(readerOf(g.mono).find({ e: { assembly: 'Game', name: 'Edge' } }).kind).toBe('found');
    });
});

describe('MONO-12: what is misread once is not kept', () => {
    it.each([old.library, 'UnityPlayer.so'])(
        'a build of %s that could not be read is read again, not refused',
        file => {
            const layout = file === old.library ? old : newer;
            const { mono, want } = withHero(layout);
            mono.unreadBuilds.add(file);
            const reader = readerOf(mono);
            expect(reader.find(QUERY)).toEqual({
                kind: 'waiting',
                for: [`${layout.library} to be readable`],
            });
            expect(reader.find(QUERY)).toEqual(want);
        },
    );

    const imageAt = (mono: FakeMono) => {
        const library = Number(mono.findModule(old.library)?.base);
        /* the list's second assembly is the game's: the last loaded comes first */
        const second = mono.pointer(mono.pointer(library + old.assemblyList) + 8);
        return mono.pointer(second) + old.assembly.image;
    };
    const staticsAt = (mono: FakeMono, hero: number) => {
        guard(old.statics.kind === 'slot', 'the old Mono keeps statics in a slot');
        const table = mono.pointer(
            mono.pointer(hero + old.cls.runtimeInfo) + old.runtimeInfo.tables,
        );
        return table + old.statics.at;
    };
    it.each<[string, (g: ReturnType<typeof withHero>) => number, number]>([
        ['statics at no address', ({ mono, hero }) => staticsAt(mono, hero), -1],
        ['statics where nothing is', ({ mono, hero }) => staticsAt(mono, hero), 0x6000_0000],
        ['an image at no address', ({ mono }) => imageAt(mono), -1],
        ['an image where nothing is', ({ mono }) => imageAt(mono), 0x6000_0000],
        [
            'a field inside the object header',
            ({ mono, hero }) => mono.pointer(hero + old.cls.fields) + old.field.offset,
            4,
        ],
    ])('%s: waited for, and right once it is', (_, placeOf, wrong) => {
        const g = withHero();
        const place = placeOf(g);
        const good = g.mono.pointer(place);
        g.mono.write(place, wrong, 8);
        const reader = readerOf(g.mono);
        expect(reader.find(QUERY).kind).toBe('waiting');
        g.mono.write(place, good, 8);
        expect(reader.find(QUERY)).toEqual(g.want);
    });
});

it.each([
    ['at once', 0, 20],
    /* a call has the time for fewer reads than one of its classes has fields */
    ['slowly, on a PC where a read takes half a millisecond', 0.5, 400],
])(
    'MONO-11: the biggest query there may be is answered, over several calls, %s',
    (_, msARead, calls) => {
        const mono = new FakeMono(old);
        const image = mono.assembly('Game', 31);
        const many = (prefix: string) =>
            Array.from({ length: MONO_LIMITS.fields }, (_, i) => `${prefix}${i}`);
        const query = Object.fromEntries(
            Array.from({ length: MONO_LIMITS.classes }, (_, i) => {
                const name = `Class${i}`;
                mono.cls(image, {
                    name,
                    fields: [
                        ...many('f').map((field, n) => ({ name: field, offset: 16 + n * 8 })),
                        ...many('s').map((field, n) => ({ name: field, offset: n, static: true })),
                    ],
                });
                return [name, { assembly: 'Game', name, fields: many('f'), statics: many('s') }];
            }),
        );
        let ms = 0;
        const reader = new MonoReader(mono, { layouts: [old], now: () => (ms += msARead) });
        const answers = Array.from({ length: calls }, () => reader.find(query));
        expect(answers[0]?.kind).toBe('waiting');
        const last = answers.at(-1);
        guard(last?.kind === 'found', 'the search ended');
        expect(Object.keys(last.classes)).toHaveLength(MONO_LIMITS.classes);
        expect(last.classes.Class31?.fields.f63).toBe(16 + 63 * 8);
    },
);

it('MONO-05: a Windows game under Proton is refused, not waited for', () => {
    const mono = new FakeMono(old);
    mono.modules.clear();
    mono.modules.set('mono-2.0-bdwgc.dll', { base: 1n, build: { kind: 'none' } });
    expect(readerOf(mono).find(QUERY)).toMatchObject({
        kind: 'refused',
        reason: expect.stringContaining('mono-2.0-bdwgc.dll'),
    });
});

describe("MONO-27: Unity 6's Windows Mono, in a game under Proton", () => {
    /* one class of everything a layout tells apart: nested, with a parent made from a generic, and a
     * static of its own */
    const PATH: MonoQuery = {
        boss: {
            assembly: 'Game',
            namespace: 'Play',
            name: 'Arena/Boss',
            fields: ['health', 'shield', 'first', 'second'],
            statics: ['current'],
        },
    };
    function arena() {
        const mono = new FakeMono(windows ?? old);
        mono.assembly('corlib');
        const image = mono.assembly('Game', 3);
        mono.assembly('Other');
        const holder = {
            name: 'Holder`1',
            fields: [
                { name: 'first', offset: 16 },
                { name: 'second', offset: 24 },
            ],
        };
        const madeFrom = mono.cls(image, holder);
        const parent = mono.cls(image, { ...holder, madeFrom });
        const outer = mono.cls(image, { name: 'Arena', namespace: 'Play' });
        mono.cls(image, { name: 'Boss', namespace: 'Play', fields: [] });
        const boss = mono.cls(image, {
            name: 'Boss',
            nestedIn: outer,
            parent,
            fields: [
                { name: 'health', offset: 40 },
                { name: 'current', offset: 8, static: true },
                { name: 'shield', offset: 44 },
            ],
        });
        const want: MonoAnswer = {
            kind: 'found',
            classes: {
                boss: {
                    fields: { health: 40, shield: 44, first: 16, second: 24 },
                    statics: { current: BigInt((mono.staticsAt.get(boss) ?? 0) + 8) },
                },
            },
            objects: { stringLength: 0x10, stringChars: 0x14, arrayLength: 0x18, arrayItems: 0x20 },
            native: engineOf(mono),
        };
        return { mono, want };
    }

    it('is read by its own build id, with the layouts the core ships', () => {
        const { mono, want } = arena();
        const loaded = mono.findModule('mono-2.0-bdwgc.dll');
        /* the GUID of that library's PDB, as its headers hold it */
        const build = { kind: 'id', id: '0b47e2fa04d39e4baf66252c55dae054' };
        expect(loaded?.build).toEqual(build);
        expect(new MonoReader(mono, { now: still }).find(PATH)).toEqual(want);
    });

    it.each<[string, LoadedBuild, string]>([
        ['another build', { kind: 'id', id: 'bb'.repeat(16) }, `build ${'bb'.repeat(16)}`],
        ['no build id', { kind: 'none' }, 'no build id'],
    ])('is refused with %s, and nothing of it is read', (_, build, said) => {
        const { mono } = arena();
        mono.modules.set('mono-2.0-bdwgc.dll', { base: 1n, build });
        const answer = new MonoReader(mono, { now: still }).find(PATH);
        expect(answer.kind).toBe('refused');
        expect(answer).toHaveProperty('reason', expect.stringContaining('mono-2.0-bdwgc.dll'));
        expect(answer).toHaveProperty('reason', expect.stringContaining(said));
        expect(mono.reads).toEqual([]);
    });

    /* the made-up game is laid out by the layout under test, so only this holds the numbers */
    it("has Linux's structs, but for a class's fields from `parent` on, 8 bytes later", () => {
        const { cls, statics, ...rest } = UNITY_6000_0_STRUCTS;
        guard(cls.genericInstance !== null, 'the newer Mono has generic instances');
        guard(statics.kind === 'after-methods', 'its statics follow the methods');
        expect(windows).toEqual({
            ...rest,
            unity: '6000.0.61f1',
            library: 'mono-2.0-bdwgc.dll',
            identity: { file: 'mono-2.0-bdwgc.dll', buildId: '0b47e2fa04d39e4baf66252c55dae054' },
            assemblyList: 0x740f90,
            cls: {
                finished: cls.finished,
                bytes: cls.bytes + 8,
                parent: cls.parent + 8,
                nestedIn: cls.nestedIn + 8,
                image: cls.image + 8,
                name: cls.name + 8,
                namespace: cls.namespace + 8,
                fields: cls.fields + 8,
                runtimeInfo: cls.runtimeInfo + 8,
                fieldCount: cls.fieldCount + 8,
                nextInRow: cls.nextInRow + 8,
                genericInstance: {
                    ...cls.genericInstance,
                    madeFrom: cls.genericInstance.madeFrom + 8,
                },
            },
            statics: { ...statics, methodCount: statics.methodCount + 8 },
        });
    });

    it('MONO-26: waits while its build id is not filled in yet, then is read by the same reader', () => {
        const { mono, want } = arena();
        const dll = 'mono-2.0-bdwgc.dll';
        const whole = fakePeImage('0b47e2fa04d39e4baf66252c55dae054');
        const image = Buffer.from(whole);
        image.fill(0, 0x1000);
        const base = mono.findModule(dll)?.base ?? 0n;
        mono.findModule = name =>
            name === dll
                ? { base, build: loadedBuildId((at, length) => image.subarray(at, at + length)) }
                : null;
        const reader = new MonoReader(mono, { now: still });
        expect(reader.find(PATH)).toEqual({ kind: 'waiting', for: [`${dll} to be readable`] });
        whole.copy(image);
        expect(reader.find(PATH)).toEqual(want);
    });

    it('waits, whichever read fails, then finds the right ones', () => {
        const whole = arena();
        readerOf(whole.mono).find(PATH);
        expect(whole.mono.reads.length).toBeGreaterThan(20);
        for (let bad = 0; bad < whole.mono.reads.length; bad++) {
            const { mono, want } = arena();
            const reader = readerOf(mono);
            mono.beforeRead = n => n === bad;
            expect(reader.find(PATH).kind, `read ${bad} failing`).toBe('waiting');
            expect(reader.find(PATH), `after read ${bad} failed`).toEqual(want);
        }
    });

    /* the layout with one number changed, for each number in it: a place is 8 further on, the bit is
     * the next one */
    function* moved(of: object, at = ''): Generator<[string, object]> {
        const entries: Array<[string, unknown]> = Object.entries(of);
        for (const [key, value] of entries) {
            if (typeof value === 'number')
                yield [at + key, { ...of, [key]: key === 'bit' ? value * 2 : value + 8 }];
            else if (typeof value === 'object' && value !== null)
                for (const [name, inner] of moved(value, `${at}${key}.`))
                    yield [name, { ...of, [key]: inner }];
        }
    }

    it('uses each place in the layout: with any one moved, the answer is not the right one', () => {
        const whole = windows ?? old;
        /* with room to look 8 further on in a class */
        const cls = { ...whole.cls, bytes: whole.cls.bytes + 8 };
        const all = [...moved({ ...whole, cls })];
        /* how much of a class is read at once: more is still right */
        const places = all.filter(([name]) => name !== 'cls.bytes');
        expect(places.length).toBe(all.length - 1);
        expect(places.length).toBeGreaterThan(25);
        for (const [name, layout] of places) {
            const { mono, want } = arena();
            const reader = new MonoReader(mono, { layouts: [layout as MonoLayout], now: still });
            const settled = () => {
                try {
                    let answer = reader.find(PATH);
                    for (let i = 0; i < 5 && answer.kind === 'waiting'; i++)
                        answer = reader.find(PATH);
                    return answer;
                } catch (e) {
                    /* Recovered: a place past the end of what is read at once is no answer either. */
                    if (e instanceof RangeError) return null;
                    throw e;
                }
            };
            expect(settled(), `${name} moved`).not.toEqual(want);
        }
    });
});

describe("MONO-30: Unity 2017.4's Windows Mono, in a game under Proton", () => {
    /* the GUID of that library's PDB, as its headers hold it */
    const BUILD = '9c5ec3c172fdbf4eaf5ee7c932e2865d';
    const DLL = 'mono.dll';

    it('is read by its own build id, with the layouts the core ships', () => {
        const { mono, want } = withHero(oldWindows);
        expect(mono.findModule(DLL)?.build).toEqual({ kind: 'id', id: BUILD });
        expect(new MonoReader(mono, { now: still }).find(QUERY)).toEqual(want);
    });

    it.each<[string, LoadedBuild]>([
        ['another build', { kind: 'id', id: 'bb'.repeat(16) }],
        ["Linux's build id", { kind: 'id', id: old.identity.buildId }],
        ['no build id', { kind: 'none' }],
    ])('is refused with %s, and nothing of it is read', (_, build) => {
        const { mono } = withHero(oldWindows);
        mono.modules.set(DLL, { base: 1n, build });
        const answer = new MonoReader(mono, { now: still }).find(heroQuery({}));
        expect(answer.kind).toBe('refused');
        expect(answer).toHaveProperty('reason', expect.stringContaining(DLL));
        expect(mono.reads).toEqual([]);
    });

    /* the made-up game is laid out by the layout under test, so only this holds the numbers */
    it("has Linux's structs, but for a class's fields from `parent` on, 8 bytes later", () => {
        const { cls, ...rest } = old;
        expect(oldWindows).toEqual({
            ...rest,
            library: DLL,
            identity: { file: DLL, buildId: BUILD },
            assemblyList: 0x267310,
            cls: {
                finished: cls.finished,
                genericInstance: null,
                bytes: cls.bytes + 8,
                parent: cls.parent + 8,
                nestedIn: cls.nestedIn + 8,
                image: cls.image + 8,
                name: cls.name + 8,
                namespace: cls.namespace + 8,
                fieldCount: cls.fieldCount + 8,
                fields: cls.fields + 8,
                runtimeInfo: cls.runtimeInfo + 8,
                nextInRow: cls.nextInRow + 8,
            },
        });
    });
});
