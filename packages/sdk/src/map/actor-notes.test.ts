import { describe, expect, it } from 'vitest';
import { ActorNotesFileSchema } from './actor-notes.js';
import { checkCatalogue } from '../catalogue/catalogue.js';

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
