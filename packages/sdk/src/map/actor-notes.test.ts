import { describe, expect, it } from 'vitest';
import { ActorNotesFileSchema } from './actor-notes.js';
import { CatalogueSchema, checkCatalogue } from '../catalogue/catalogue.js';

describe('actor notes', () => {
    it('MAP-20: take an actor’s HP, stats, weaknesses and drops', () => {
        const file = {
            actors: {
                axe_knight: {
                    hp: 32,
                    stats: [{ label: 'EXP', value: '12' }],
                    weakTo: ['Holy'],
                    resists: ['Cut'],
                    /* QUEST-12: the game's record of a drop had */
                    drops: [
                        {
                            item: 'Potion',
                            chance: 0.03125,
                            hadWhen: { bit: { set: 'rare', index: 0, mask: 1 } },
                        },
                        { item: 'Heart' },
                    ],
                },
            },
        };
        expect(ActorNotesFileSchema.parse(file)).toEqual(file);
    });

    it.each([
        ['a field the core draws nowhere', { nickname: 'Axe Knight' }],
        ['a drop chance above one', { drops: [{ item: 'Potion', chance: 2 }] }],
        ['a drop chance of nothing', { drops: [{ item: 'Potion', chance: 0 }] }],
        ['an empty weakness list', { weakTo: [] }],
        ['negative HP', { hp: -1 }],
        [
            'a drop whose hadWhen is no condition',
            { drops: [{ item: 'Potion', hadWhen: { flag: '' } }] },
        ],
    ])('MAP-20: refuse %s', (_what, facts) => {
        expect(ActorNotesFileSchema.safeParse({ actors: { x: facts } }).success).toBe(false);
    });
});

describe('QUEST-09, QUEST-10: an actor named for the Ref list, with the record of meeting it', () => {
    it('takes a name and a seenWhen condition, and refuses a malformed one', () => {
        const ok = ActorNotesFileSchema.safeParse({
            actors: {
                bat: { name: 'Bat', seenWhen: { bit: { set: 'castle', index: 3, mask: 1 } } },
            },
        });
        expect(ok.success).toBe(true);
        expect(
            ActorNotesFileSchema.safeParse({ actors: { bat: { seenWhen: { bogus: 1 } } } }).success,
        ).toBe(false);
    });

    it('QUEST-103: takes a namedWhen condition, and refuses a malformed one', () => {
        const withNamed = (namedWhen: unknown) =>
            ActorNotesFileSchema.safeParse({ actors: { bat: { name: 'Bat', namedWhen } } }).success;
        expect(withNamed({ counter: 'story', gte: 4 })).toBe(true);
        expect(withNamed({ bogus: 1 })).toBe(false);
    });

    it("counts the list's section id among the Ref sections' ids", () => {
        const problems = checkCatalogue({
            items: [],
            counters: [],
            flagSets: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: [{ id: 'enemies', title: 'E', entries: [{ id: 'a', title: 'A' }] }],
            chips: [],
            pinRules: [],
            actorNotes: { file: 'n.json', reference: { id: 'enemies', title: 'Enemies' } },
        });
        expect(problems).toEqual(['duplicate reference section id "enemies"']);
    });
});

describe("QUEST-11: an actor's picture", () => {
    it.each([
        ['a picture id', 'enemy-list-001', true],
        ['a path out of its folder', '../icons/x', false],
        ['upper case', 'Bat', false],
        ['empty', '', false],
    ])('%s', (_what, picture, ok) => {
        expect(ActorNotesFileSchema.safeParse({ actors: { bat: { picture } } }).success).toBe(ok);
    });
});

describe('QUEST-13: where it is met and how to fight it', () => {
    const long = 'x'.repeat(200);
    it.each([
        ['a tip longer than a stats value', { tip: long }, true],
        ['where lines longer than a stats value', { where: [long, 'E1M1'] }, true],
        ['a stats value stays capped', { stats: [{ label: 'Tip', value: long }] }, false],
        ['an empty where', { where: [] }, false],
        ['an empty tip', { tip: '' }, false],
    ])('%s', (_what, facts, ok) => {
        expect(ActorNotesFileSchema.safeParse({ actors: { bat: facts } }).success).toBe(ok);
    });
});

describe('QUEST-14: the names are safe', () => {
    const cat = (reference: Record<string, unknown>) =>
        CatalogueSchema.shape.actorNotes.safeParse({
            file: 'n.json',
            reference: { id: 'enemies', title: 'E', ...reference },
        }).success;
    it('is an optional flag on the Ref section', () => {
        expect(cat({})).toBe(true);
        expect(cat({ namesSafe: true })).toBe(true);
        expect(cat({ namesSafe: 'yes' })).toBe(false);
    });
});

describe('QUEST-100: a drop names the catalogue item it is', () => {
    it('takes an itemId beside the drop text, and keeps it apart from what the card draws', () => {
        const file = {
            actors: { x: { drops: [{ item: 'Crissaegrim, rarely', itemId: 'crissaegrim' }] } },
        };
        expect(ActorNotesFileSchema.parse(file)).toEqual(file);
    });

    it.each([
        ['an empty itemId', { item: 'A', itemId: '' }],
        ['an itemId that is no id', { item: 'A', itemId: 'Two Words!' }],
    ])('refuses %s', (_c, drop) => {
        expect(ActorNotesFileSchema.safeParse({ actors: { x: { drops: [drop] } } }).success).toBe(
            false,
        );
    });
});

describe('QUEST-108: absent until it may be named', () => {
    const read = (ogre: object) =>
        ActorNotesFileSchema.safeParse({ actors: { ogre: { name: 'Ogre', ...ogre } } });

    it('is taken with either condition that can name it', () => {
        const when = { flag: 'woods' };
        expect(read({ absentUntilNamed: true, seenWhen: when }).success).toBe(true);
        expect(read({ absentUntilNamed: true, namedWhen: when }).success).toBe(true);
        expect(read({}).success).toBe(true);
    });

    it('is refused with neither, and the message says why', () => {
        expect(read({ absentUntilNamed: true }).error?.issues.map(i => i.message)).toEqual([
            'absentUntilNamed needs seenWhen or namedWhen: nothing would ever name it',
        ]);
    });
});
