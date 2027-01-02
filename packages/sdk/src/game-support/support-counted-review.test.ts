import { describe, expect, it } from 'vitest';
import type { GamePack } from '../pack/pack.js';
import type { ReferenceEntry } from '../guide.js';
import { SAMPLE_PACK } from './testing/sample-game.js';
import { countedMarks, type CountedMarks } from './support-counted.js';

/* the lead's review of #1296 (8374): what a count must not raise with nothing new to see */

type Cat = GamePack['catalogue'];

const count = (over: Partial<Cat>): CountedMarks =>
    countedMarks({
        pack: { catalogue: { ...SAMPLE_PACK.catalogue, ...over }, describeState: () => [] },
        capabilities: [],
    });

const many = <T>(n: number, make: (i: number) => T): T[] =>
    Array.from({ length: n }, (_, i) => make(i));
const entry = (id: string, over: Partial<ReferenceEntry> = {}): ReferenceEntry => ({
    id,
    title: id,
    ...over,
});
const section = (id: string, entries: ReferenceEntry[], over: Record<string, unknown> = {}) => ({
    id,
    title: id,
    entries,
    ...over,
});
const manualOf = (sections: unknown[]): Partial<Cat> => {
    const parsed: unknown = { sections };
    return { manual: parsed as Cat['manual'] };
};
const row = (buttons?: string[]) => ({
    label: 'L',
    detail: 'D',
    ...(buttons ? { buttons } : {}),
});

describe('SUPPORT-40: a pack with no manual', () => {
    it('is read from its Reference for the controls picture', () => {
        const withPad = [
            section('pad', [entry('c', { rows: [row(['A'])] })], { pad: 'xbox' }),
        ] as Cat['reference'];
        expect(count({ reference: withPad })['ref.controllerPicture']).toBe('yes');
        const noPad = [section('pad', [entry('c', { rows: [row()] })])] as Cat['reference'];
        expect(count({ reference: noPad })['ref.controllerPicture']).toBe('no');
        const byEntry = [
            section('pad', [entry('c', { pad: 'xbox', rows: [row(['A'])] })]),
        ] as Cat['reference'];
        expect(count({ reference: byEntry })['ref.controllerPicture']).toBe('yes');
    });

    it('leaves out the ids whose page kind it cannot know', () => {
        const reference = [
            section('cast', [entry('p', { revealWhen: { flag: 'f' }, icon: 'x' })]),
            section('lore', [entry('l')]),
        ];
        const marks = count({ reference });
        for (const id of [
            'ref.people',
            'ref.backstory',
            'ref.storySoFar',
            'ref.fillsInAsYouPlay',
            'ref.moveButtons',
        ]) {
            expect(marks).not.toHaveProperty(id);
        }
    });
});

describe('SUPPORT-40: what is on a manual page', () => {
    const people = manualOf([{ id: 'c', title: 'Cast', kind: 'people', ref: 'cast' }]);

    it('a people page counts the entries that are people, not enemies or how to play', () => {
        const reference = [
            section('cast', [entry('how'), entry('boss'), entry('foe', { filters: { k: ['a'] } })]),
        ];
        /* no portrait on the page: can't tell, not no */
        expect(count({ reference, ...people })).not.toHaveProperty('ref.people');
        const withPerson = [section('cast', [entry('how'), entry('ann', { icon: 'ann' })])];
        expect(count({ reference: withPerson, ...people })['ref.people']).toBe('yes');
    });

    it('only what waits for the save fills in: backstory is not counted against it', () => {
        const manual = manualOf([
            { id: 'c', title: 'Cast', kind: 'people', ref: 'cast' },
            { id: 'd', title: 'Story', kind: 'story', ref: 'lore' },
        ]);
        const lore = section(
            'lore',
            many(5, i => entry(`l${i}`)),
        );
        const still = [
            section('cast', [entry('a', { icon: 'a' }), entry('b', { icon: 'b' })]),
            lore,
        ];
        expect(count({ reference: still, ...manual })['ref.fillsInAsYouPlay']).toBe('no');
        const wait = { revealWhen: { flag: 'f' } };
        const waiting = [
            section('cast', [
                entry('a', { icon: 'a', ...wait }),
                entry('b', { icon: 'b', ...wait }),
            ]),
            lore,
        ];
        expect(count({ reference: waiting, ...manual })['ref.fillsInAsYouPlay']).toBe('yes');
    });

    it('the enemies page of actorNotes fills in, unless the manual names every one', () => {
        const reference = [section('cast', [entry('a', { icon: 'a' })])];
        const actorNotes = { file: 'f', reference: { id: 'r', title: 'R' } };
        expect(count({ reference, ...people })['ref.fillsInAsYouPlay']).toBe('no');
        expect(count({ reference, ...people, actorNotes })['ref.fillsInAsYouPlay']).toBe('partial');
        const known = { file: 'f', reference: { id: 'r', title: 'R', namesSafe: true } };
        expect(count({ reference, ...people, actorNotes: known })['ref.fillsInAsYouPlay']).toBe(
            'no',
        );
    });

    it('a reveal that holds on an empty save is not waiting', () => {
        const never = { not: { has: 'sword' } };
        const reference = [
            section('cast', [
                entry('a', { icon: 'a', revealWhen: never }),
                entry('b', { icon: 'b', when: never }),
            ]),
            section('sofar', [entry('s', { when: never })]),
        ];
        expect(count({ reference, ...people })['ref.fillsInAsYouPlay']).toBe('no');
        const story = manualOf([
            { id: 'd', title: 'Story', kind: 'story', ref: 'cast', soFar: 'sofar' },
        ]);
        expect(count({ reference, ...story })['ref.storySoFar']).toBe('partial');
        const waits = [section('sofar', [entry('s', { when: { flag: 'f' } })]), reference[0]!];
        expect(count({ reference: waits, ...story })['ref.storySoFar']).toBe('yes');
    });

    it('only a filter on the enemies page is an enemy filter', () => {
        const filters = [{ id: 'k', label: 'Kind', choices: [{ id: 'a', label: 'A' }] }];
        const reference = [section('cast', [entry('a')], { filters })];
        expect(count({ reference })['ref.enemyFilters']).toBe('no');
    });
});

describe('SUPPORT-40: items', () => {
    const layouts = (ids: string[]): Cat['inventoryLayouts'] => [
        { kind: 'counters', id: 'l', title: 'T', counters: ids },
    ];

    it('counts a counter drawn as another max, as a slot count or by the level', () => {
        const counters = [
            { id: 'hp', label: 'HP', max: 'hpMax' },
            { id: 'hpMax', label: 'Max HP' },
            { id: 'pots', label: 'Potions' },
            { id: 'xp', label: 'XP' },
            { id: 'lv', label: 'Lv' },
            { id: 'o1', label: 'Other 1' },
            { id: 'o2', label: 'Other 2' },
            { id: 'o3', label: 'Other 3' },
            { id: 'o4', label: 'Other 4' },
            { id: 'o5', label: 'Other 5' },
        ];
        const items = [{ id: 'potion', label: 'Potion', count: 'pots' }];
        const grid: Cat['inventoryLayouts'][number] = {
            kind: 'slotGrid',
            id: 's',
            title: 'S',
            columns: 1,
            slots: ['potion'],
        };
        const inventoryLayouts = [...layouts(['hp']), grid];
        const levelProgress = { toNext: 'xp', level: 'lv' };
        /* hp, its max, the slot's count, xp and lv: 5 of 10 */
        expect(count({ counters, items, inventoryLayouts, levelProgress })['items.counts']).toBe(
            'partial',
        );
        const six = counters.slice(0, 6);
        expect(
            count({ counters: six, items, inventoryLayouts, levelProgress })['items.counts'],
        ).toBe('yes');
        /* an item's count that no slot shows is not shown */
        expect(
            count({ counters: six, items, inventoryLayouts: layouts(['hp']) })['items.counts'],
        ).toBe('partial');
    });

    it('a level shown as a counter is a half, with what the next needs a yes', () => {
        const counters = [
            { id: 'lv', label: 'Level' },
            { id: 'xp', label: 'XP to next level' },
        ];
        expect(count({ counters, inventoryLayouts: layouts(['lv']) })['items.level']).toBe(
            'partial',
        );
        expect(count({ counters, inventoryLayouts: layouts(['lv', 'xp']) })['items.level']).toBe(
            'partial',
        );
        expect(count({ counters, inventoryLayouts: [] })['items.level']).toBe('no');
    });

    it('a level by its label is a half at most, and "Exp. Egg" or "Girl Next Door" say nothing', () => {
        const level = { id: 'lv', label: 'Level' };
        for (const label of ['Exp. Egg held', 'Girl Next Door', 'Next level', 'XP']) {
            const counters = [level, { id: 'o', label }];
            expect(count({ counters, inventoryLayouts: layouts(['lv', 'o']) })['items.level']).toBe(
                'partial',
            );
        }
        const eggs = [{ id: 'e', label: 'Exp. Egg held' }];
        expect(count({ counters: eggs, inventoryLayouts: layouts(['e']) })['items.level']).toBe(
            'no',
        );
        const girl = [{ id: 'g', label: 'Girl Next Door' }];
        expect(count({ counters: girl, inventoryLayouts: layouts(['g']) })['items.level']).toBe(
            'no',
        );
    });

    it('a summary, a place and a question have a least length, and questions differ', () => {
        const items = [{ id: 'a', label: 'a' }];
        const guide = (over: Partial<ReferenceEntry>) => ({
            items,
            itemGuide: [{ id: 'g', title: 'G', item: 'a', ...over }],
        });
        expect(count(guide({ summary: 'ok' }))['items.details']).toBe('no');
        expect(count(guide({ summary: 'a'.repeat(14) }))['items.details']).toBe('no');
        expect(count(guide({ summary: 'a'.repeat(15) }))['items.details']).toBe('yes');
        expect(count(guide({ summary: 'Fills both.' }))['items.details']).toBe('no');
        expect(count(guide({ summary: 'Fills both hearts.' }))['items.details']).toBe('yes');
        expect(count(guide({ summary: 'what it does and when to use it' }))['items.details']).toBe(
            'yes',
        );
        expect(count(guide({ where: 'x' }))['items.whereToFind']).toBe('no');
        expect(count(guide({ where: 'in the cellar' }))['items.whereToFind']).toBe('yes');
        /* a thing that has only a pin has a place */
        expect(count(guide({ pinId: 'p' }))['items.whereToFind']).toBe('yes');
        const chips = (make: (i: number) => string) =>
            many(3, i => ({ id: `c${i}`, label: 'L', prompt: make(i) }));
        expect(count({ chips: chips(() => 'Hi') })['chat.suggestions']).toBe('no');
        expect(count({ chips: chips(() => 'Where do I go next?') })['chat.suggestions']).toBe(
            'partial',
        );
        expect(
            count({ chips: chips(i => `Where do I go next in part ${i}?`) })['chat.suggestions'],
        ).toBe('yes');
    });
});

describe('SUPPORT-40: named conditions, empty saves and entries without a portrait', () => {
    const people = manualOf([{ id: 'c', title: 'Cast', kind: 'people', ref: 'cast' }]);

    it('resolves a { ref } in a revealWhen, also inside not and all', () => {
        const conditions = { c2: { flag: 'f' }, c3: { not: { flag: 'f' } } };
        const reference = [
            section('cast', [
                entry('a', { icon: 'a', revealWhen: { ref: 'c2' } as never }),
                entry('b', { icon: 'b', revealWhen: { not: { ref: 'c3' } } as never }),
                entry('d', { icon: 'd', when: { all: [{ ref: 'c2' }] } as never }),
            ]),
        ];
        expect(() => count({ reference, conditions, ...people })).not.toThrow();
        expect(count({ reference, conditions, ...people })['ref.fillsInAsYouPlay']).toBe('yes');
    });

    it('counts every entry of a people page (the how-to-play page is told by its page, SUPPORT-57): a missing portrait is not no', () => {
        const wait = { revealWhen: { flag: 'f' } };
        const reference = [section('cast', [entry('a', wait), entry('b', wait), entry('c', wait)])];
        expect(count({ reference, ...people })['ref.fillsInAsYouPlay']).toBe('yes');
        expect(count({ reference, ...people })).not.toHaveProperty('ref.people');
    });

    it('a reveal always true on an empty save is not waiting', () => {
        const always = [{ counter: 'x', gte: 0 }, { not: { flag: 'x' } }];
        for (const cond of always) {
            const reference = [section('cast', [entry('a', { icon: 'a', revealWhen: cond })])];
            expect(count({ reference, ...people })['ref.fillsInAsYouPlay']).toBe('no');
        }
        const reference = [
            section('cast', [entry('a', { icon: 'a', revealWhen: { counter: 'x', gte: 1 } })]),
        ];
        expect(count({ reference, ...people })['ref.fillsInAsYouPlay']).toBe('yes');
    });
});
