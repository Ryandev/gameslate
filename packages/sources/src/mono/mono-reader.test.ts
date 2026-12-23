import { guardNotNull, MONO_LIMITS, type MonoAnswer, type MonoQuery } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { MONO_LAYOUTS, type MonoLayout } from './mono-layouts.js';
import { MonoReader, MS_A_CALL, READS_A_CALL } from './mono-reader.js';
import { FakeMono } from './testing/fake-mono.js';

const [first] = MONO_LAYOUTS;
guardNotNull(first, 'no layout to test with');
const old: MonoLayout = first;

/* the newer Mono's shape: named by UnityPlayer.so, statics after the methods. Its numbers are made
 * up; it shows that such a library is one more entry (docs/specs/unity-mono.md). */
const newer: MonoLayout = {
    ...old,
    library: 'libmonobdwgc-2.0.so',
    identity: { file: 'UnityPlayer.so', buildId: 'aa'.repeat(20) },
    classTable: { size: 0x4d8, rows: 0x4e0 },
    statics: { kind: 'after-methods', methods: 0x48, methodCount: 0x9c },
};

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
        g.mono.modules.set('UnityPlayer.so', { base: 1n, buildId: newer.identity.buildId });
        expect(readerOf(g.mono).find(QUERY)).toEqual(g.want);
    });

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
    it('for the library, then an assembly, then a class, then its making, then its statics', () => {
        const g = game();
        const library = g.mono.findModule(old.library);
        guardNotNull(library, 'the fake has its library');
        g.mono.modules.clear();
        const reader = readerOf(g.mono);
        const waits = (what: string) =>
            expect(reader.find(heroQuery({ statics: ['current'], assembly: 'Late' }))).toEqual({
                kind: 'waiting',
                for: [what],
            });
        waits("the game to load Unity's Mono");
        g.mono.modules.set(old.library, library);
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
        expect(reader.find(heroQuery({ statics: ['current'], assembly: 'Late' })).kind).toBe(
            'found',
        );
        /* memory mapped since the last look is seen: once a look, but not for the last answer */
        expect(g.mono.refreshes).toBe(6);
    });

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
    it.each([
        ['another build id', { buildId: 'bb'.repeat(20) }, `build ${'bb'.repeat(20)}`],
        ['no build id', { buildId: null }, 'no build id'],
    ])('MONO-05, MONO-14: a library with %s, for the session', (_, { buildId }, said) => {
        const { mono } = withHero();
        mono.modules.set('libmono.so', { base: 1n, buildId });
        const reader = readerOf(mono);
        const answer = reader.find(QUERY);
        expect(answer).toMatchObject({ kind: 'refused' });
        expect(answer).toHaveProperty('reason', expect.stringContaining('libmono.so'));
        expect(answer).toHaveProperty('reason', expect.stringContaining(said));
        expect(mono.reads).toEqual([]);
        mono.modules.set('libmono.so', { base: 1n, buildId: old.identity.buildId });
        expect(reader.find(heroQuery({}))).toEqual(answer);
    });

    it("MONO-05: the newer Mono, which has no layout yet, even with the old one's build id", () => {
        const { mono } = withHero();
        mono.modules.clear();
        mono.modules.set('libmonobdwgc-2.0.so', { base: 1n, buildId: old.identity.buildId });
        expect(new MonoReader(mono).find(QUERY)).toHaveProperty(
            'reason',
            expect.stringContaining('libmonobdwgc-2.0.so'),
        );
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

    it('MONO-09: a per-thread static looked at before Mono had marked it', () => {
        const g = game();
        const hero = g.mono.cls(g.image, {
            name: 'Hero',
            namespace: 'Play',
            fields: g.heroFields,
            setUp: false,
        });
        const reader = readerOf(g.mono);
        const query = heroQuery({ statics: ['perThread'] });
        expect(reader.find(query)).toEqual({ kind: 'waiting', for: ['Play.Hero to be set up'] });
        g.mono.setUp(hero);
        expect(reader.find(query)).toHaveProperty(
            'reason',
            "Play.Hero's perThread is kept once per thread",
        );
    });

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
    const { mono } = withHero();
    const secret = 'home-user-secret';
    mono.modules.set('libmono.so', { base: 1n, buildId: 'cc'.repeat(20) });
    mono.assembly(secret);
    const answers = [readerOf(mono).find(QUERY), new MonoReader(game().mono).find(QUERY)];
    for (const answer of answers) {
        expect(JSON.stringify(answer)).not.toContain('/');
        expect(JSON.stringify(answer)).not.toContain(secret);
    }
});
