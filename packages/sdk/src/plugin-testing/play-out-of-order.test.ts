import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue-schema.js';
import type { Condition } from '../condition.js';
import { playAsNext } from './play-as-next.js';
import { playOutOfOrder } from './play-out-of-order.js';

type Chapter = NonNullable<Catalogue['walkthrough']>['chapters'][number];
type Step = Chapter['steps'][number];

const step = (id: string, done: Condition = { flag: id }): Step => ({
    id,
    title: `Do ${id}`,
    text: 'Do it.',
    done,
});
const chapter = (id: string, ...steps: Step[]): Chapter => ({ id, title: id, steps });
const game = (...chapters: Chapter[]): Catalogue => ({
    items: [],
    counters: [{ id: 'story', label: 'Story', format: 'number' }],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
    walkthrough: { chapters },
});

/* as Castlevania: Symphony of the Night had it until 2026-12-30: a chapter ended on a relic nobody needs */
const LIBRARY = [step('meet'), step('jewel')];
const WOLF = step('wolf');
const CHAPEL = chapter('chapel', step('hippogryph'), step('stone'));
const NEEDED = { meet: [], jewel: ['meet'], stone: ['jewel'] };

describe('TEMPLATE-18: playOutOfOrder', () => {
    it('finds a chapter that ends on a step the player can leave out', () => {
        const old = game(chapter('library', ...LIBRARY, WOLF), CHAPEL);
        expect(playOutOfOrder(old, NEEDED)).toEqual([
            'stone is missing (chapel), and Next stays at wolf (library), which can be left out',
            'nothing needed is missing, and Next stays at wolf (library), which can be left out',
        ]);
        const divided = game(
            chapter('library', ...LIBRARY),
            chapter('chapel', WOLF, ...CHAPEL.steps),
        );
        expect(playOutOfOrder(divided, NEEDED)).toEqual([]);
    });

    it('finds a chapter whose last step can be done before another it needs', () => {
        const crystals = [step('ice'), step('turtle')];
        const needed = { ice: [], turtle: [], tower: ['ice', 'turtle'] };
        const tower = chapter('tower', step('smith'), step('tower'));
        expect(playOutOfOrder(game(chapter('crystals', ...crystals), tower), needed)).toEqual([
            'ice is missing (crystals), and Next went past it to smith (tower)',
        ]);
        /* a last step that waits for them all */
        const all = step('all', { all: [{ flag: 'ice' }, { flag: 'turtle' }] });
        expect(playOutOfOrder(game(chapter('crystals', ...crystals, all), tower), needed)).toEqual(
            [],
        );
        /* or one that can't come first */
        expect(
            playOutOfOrder(game(chapter('crystals', ...crystals), tower), {
                ...needed,
                turtle: ['ice'],
            }),
        ).toEqual([]);
    });

    it('finds a step left out that is Next with nothing needed left, but for one the save never shows done', () => {
        const last = { ...step('last') };
        expect(
            playOutOfOrder(game(chapter('end', step('fight'), step('extra'))), { fight: [] }),
        ).toEqual([
            'nothing needed is missing, and Next stays at extra (end), which can be left out',
        ]);
        delete last.done;
        expect(playOutOfOrder(game(chapter('end', step('fight'), last)), { fight: [] })).toEqual(
            [],
        );
        const errand = { ...chapter('errands', step('extra')), optional: true };
        expect(playOutOfOrder(game(errand, chapter('end', step('fight'))), { fight: [] })).toEqual(
            [],
        );
    });

    it('leaves alone what a later step shows done, and a story told by one number', () => {
        const at = (gte: number): Condition => ({ counter: 'story', gte });
        const told = game(
            chapter('one', step('a', at(5)), step('b', at(9))),
            chapter('two', step('c', at(20)), step('d', at(30))),
        );
        expect(playOutOfOrder(told, { a: [], b: ['a'], c: ['b'], d: ['c'] })).toEqual([]);
        /* whatever order they are written in */
        expect(playOutOfOrder(told, { d: ['c'], c: ['b'], b: ['a'], a: [] })).toEqual([]);
    });

    it('finds a step told in a chapter before that of one it waits for', () => {
        const told = game(chapter('one', step('a'), step('gate')), chapter('two', step('key')));
        expect(playOutOfOrder(told, { a: [], key: ['a'], gate: ['key'] })).toEqual([
            'key is missing (two), and Next stays at gate (one), which waits for it',
        ]);
    });

    it('plays the story it is given, and no other', () => {
        const of = (variant: string, s: Step): Step => ({ ...s, when: { variant } });
        const two = game(
            chapter(
                'one',
                of('first', step('a')),
                of('second', step('x')),
                of('second', step('b')),
            ),
            chapter('two', step('c')),
        );
        expect(playOutOfOrder(two, { a: [], c: ['a'] }, { variant: 'first' })).toEqual([]);
        expect(playOutOfOrder(two, { x: [], c: ['x'] }, { variant: 'second' })).toContain(
            'c is missing (two), and Next stays at b (one), which can be left out',
        );
        expect(() => playOutOfOrder(two, { x: [], c: ['x'] }, { variant: 'first' })).toThrow(
            /x is no tracked step/,
        );
    });

    it('refuses a list that would pass on nothing', () => {
        const fine = game(chapter('one', step('a'), { ...step('b') }), chapter('two', step('c')));
        expect(() => playOutOfOrder(fine, {})).toThrow(/names no step/);
        expect(() => playOutOfOrder(fine, { nobody: [] })).toThrow(/nobody is no tracked step/);
        expect(() => playOutOfOrder(fine, { a: ['b'] })).toThrow(
            /a waits for b, which isn't in the list/,
        );
        expect(() => playOutOfOrder(fine, { a: ['c'], c: ['a'] })).toThrow(/waits for itself/);
        const errands = game(
            { ...chapter('errands', step('a')), optional: true },
            chapter('two', step('c')),
        );
        expect(() => playOutOfOrder(errands, { a: [], c: [] })).toThrow(
            /a is in an optional chapter/,
        );
        const never = game(
            chapter('one', step('a', { all: [{ flag: 'x' }, { not: { flag: 'x' } }] })),
        );
        expect(() => playOutOfOrder(never, { a: [] })).toThrow(/a can't be made done/);
        /* one number shows both done, and the list doesn't say that b waits for a */
        const told = game(
            chapter('one', step('a', { counter: 'story', gte: 5 })),
            chapter('two', step('b', { counter: 'story', gte: 9 })),
        );
        expect(() => playOutOfOrder(told, { a: [], b: [] })).toThrow(
            /a reads done with only the others done/,
        );
    });

    it('is the walk named when a condition can’t be made', () => {
        const fine = game(chapter('one', step('a')));
        const odd = { mode: 'hard' } as unknown as Condition;
        expect(() => playOutOfOrder(fine, { a: [] }, odd)).toThrow(/^playOutOfOrder can't make/);
        expect(() => playAsNext(fine, odd)).toThrow(/^playAsNext can't make/);
    });
});
