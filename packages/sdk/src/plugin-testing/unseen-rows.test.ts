import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue.js';
import type { Condition } from '../condition.js';
import { unseenRows } from './unseen-rows.js';

const SDK = path.resolve(import.meta.dirname, '../..');

/* the coin is handed over to finish the errand, so it isn't held once the errand is done */
const handedOver: Condition = { all: [{ flag: 'errand' }, { not: { has: 'coin' } }] };
const pack = (done: Condition, extra: Partial<Catalogue> = {}): Catalogue => ({
    items: [{ id: 'coin', label: 'Gil Coin' }],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [{ id: 'errand', title: 'Hand it over', group: 'side', done }],
    collectibles: [],
    reference: [
        {
            id: 'notes',
            title: 'Notes',
            entries: [
                { id: 'gil', title: 'Gil Coin' },
                { id: 'mill', title: 'Old Mill' },
            ],
        },
    ],
    chips: [],
    pinRules: [],
    ...extra,
});

describe('TEMPLATE-20: unseenRows', () => {
    it('names a Ref row titled with an item that is not held once everything is done', () => {
        expect(unseenRows(pack(handedOver))).toEqual([
            'reference notes/gil: "Gil Coin" still reads Not seen yet with everything done and held',
        ]);
    });

    it('passes a pack whose rows are all drawn, the item held among them', () => {
        expect(unseenRows(pack({ flag: 'errand' }))).toEqual([]);
    });

    it('names a quest titled with an item not held, never done, as a Missions row', () => {
        const cat = pack(handedOver, {
            reference: [],
            missions: [
                { id: 'errand', title: 'Hand it over', group: 'side', done: handedOver },
                {
                    id: 'coin_quest',
                    title: 'Gil Coin',
                    group: 'side',
                    done: { all: [{ flag: 'a' }, { not: { flag: 'a' } }] },
                },
            ],
        });
        expect(unseenRows(cat)).toEqual([
            'mission coin_quest: "Gil Coin" still reads Not seen yet with everything done and held',
        ]);
    });

    it('does not name a row a Missions section keeps back by its own reveal', () => {
        const cat = pack(handedOver, {
            missionSections: [{ section: 'Side', revealWhen: { flag: 'late' } }],
            missions: [
                {
                    id: 'errand',
                    title: 'Hand it over',
                    group: 'side',
                    section: 'Side',
                    done: handedOver,
                },
            ],
            /* names the quest, which its section keeps back until the reveal holds */
            reference: [
                { id: 'notes', title: 'Notes', entries: [{ id: 'tip', title: 'Hand it over' }] },
            ],
        });
        expect(unseenRows(cat)).toEqual([]);
    });

    it('refuses a story naming a variant the catalogue lacks', () => {
        expect(() => unseenRows(pack(handedOver), { variant: 'nope' })).toThrow(/nope/);
    });
});

describe('TEMPLATE-21: the template runs it', () => {
    it('asserts it is empty for every pack and carries no copy of the play', () => {
        const text = fs.readFileSync(path.join(SDK, 'template/plugin/next-step.test.ts'), 'utf8');
        expect(text).toContain('unseenRows');
        expect(text).toContain("from '@mabelguide/sdk/testing'");
        expect(text).not.toMatch(/function (newGame|make|unseenRows)\b/);
    });
});
