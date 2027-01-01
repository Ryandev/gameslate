import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue-schema.js';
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

describe('TEMPLATE-21: unseenRows', () => {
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

    const refOnly = (entries: Catalogue['reference'][number]['entries']) =>
        pack(handedOver, { reference: [{ id: 'notes', title: 'Notes', entries }] });
    const twoVariants = [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
    ];
    const impossible: Condition = { all: [{ flag: 'z' }, { not: { flag: 'z' } }] };

    it('passes a row opened by its own revealWhen, which nothing in the play sets', () => {
        const cat = refOnly([
            { id: 'mill', title: 'Old Mill', done: impossible, revealWhen: { flag: 'met_bob' } },
        ]);
        expect(unseenRows(cat)).toEqual([]);
    });

    it('judges each row with its own reveal, though two reveals exclude each other', () => {
        const cat = refOnly([
            {
                id: 'mill',
                title: 'Old Mill',
                done: impossible,
                revealWhen: { flag: 'chapter_two' },
            },
            {
                id: 'barn',
                title: 'Old Barn',
                done: impossible,
                revealWhen: { not: { flag: 'chapter_two' } },
            },
        ]);
        expect(unseenRows(cat)).toEqual([]);
    });

    it('still names an item-titled row with no reveal beside one that has one', () => {
        const cat = refOnly([
            { id: 'mill', title: 'Old Mill', done: impossible, revealWhen: { flag: 'met_bob' } },
            { id: 'bare', title: 'Gil Coin, again' },
        ]);
        expect(unseenRows(cat)).toEqual([
            'reference notes/bare: "Gil Coin, again" still reads Not seen yet with everything done and held',
        ]);
    });

    it('passes a mission with a reveal inside a section with another reveal', () => {
        const cat = pack(handedOver, {
            reference: [],
            missionSections: [{ section: 'Side', revealWhen: { flag: 'late' } }],
            missions: [
                { id: 'errand', title: 'Hand it over', group: 'side', done: handedOver },
                {
                    id: 'mill_quest',
                    title: 'Old Mill',
                    group: 'side',
                    section: 'Side',
                    revealWhen: { flag: 'asked' },
                    done: impossible,
                },
            ],
        });
        expect(unseenRows(cat)).toEqual([]);
    });

    it('throws on a reveal the play cannot make hold', () => {
        const odd = { mode: 'hard' } as unknown as Condition;
        const cat = refOnly([{ id: 'gil', title: 'Gil Coin', revealWhen: odd }]);
        expect(() => unseenRows(cat)).toThrow(/^unseenRows can't make/);
    });

    it('throws on a done the play cannot make hold', () => {
        const odd = { mode: 'hard' } as unknown as Condition;
        expect(() => unseenRows(pack(odd))).toThrow(/^unseenRows can't make/);
    });

    it('leaves out a Ref entry or section whose `when` is unmet', () => {
        const entry = refOnly([{ id: 'gil', title: 'Gil Coin', when: { variant: 'b' } }]);
        expect(unseenRows({ ...entry, variants: twoVariants }, { variant: 'a' })).toEqual([]);
        const section = pack(handedOver, {
            variants: twoVariants,
            reference: [
                {
                    id: 'notes',
                    title: 'Notes',
                    when: { variant: 'b' },
                    entries: [{ id: 'gil', title: 'Gil Coin' }],
                },
            ],
        });
        expect(unseenRows(section, { variant: 'a' })).toEqual([]);
    });

    it('names a Ref entry with an item that is not held', () => {
        const cat = refOnly([{ id: 'gil', title: 'Gil Coin', item: 'coin' }]);
        expect(unseenRows(cat)).toHaveLength(1);
    });

    it('passes rows seen only in their own story, or under exclusive flags', () => {
        const row = (
            id: string,
            done: Condition,
            when?: Condition,
        ): Catalogue['missions'][number] => ({
            id,
            title: 'Gil Coin',
            group: 'side',
            done,
            ...(when ? { when } : {}),
        });
        const missions: Catalogue['missions'] = [
            { id: 'errand', title: 'Hand it over', group: 'side', done: handedOver },
            row('qa', { variant: 'a' }, { variant: 'a' }),
            row('qb', { variant: 'b' }, { variant: 'b' }),
            row('xa', { flag: 'pick' }),
            row('xb', { not: { flag: 'pick' } }),
        ];
        const cat = pack(handedOver, { variants: twoVariants, missions, reference: [] });
        expect(unseenRows(cat)).toEqual([]);
        /* a truly unseen row is still caught in the same pack */
        const more = { ...cat, missions: [...missions, row('never', impossible)] };
        expect(unseenRows(more)).toEqual([
            'mission never: "Gil Coin" still reads Not seen yet with everything done and held',
        ]);
    });

    it('does not let a mission’s own reveal hide a held item from the names', () => {
        const cat = pack(
            { flag: 'errand' },
            {
                missions: [
                    {
                        id: 'errand',
                        title: 'Hand it over',
                        group: 'side',
                        revealWhen: { flag: 'x' },
                        done: { flag: 'errand' },
                    },
                ],
            },
        );
        expect(unseenRows(cat)).toEqual([]);
    });

    it('does not name a Ref row titled like a chapter, which real play reaches', () => {
        const cat = refOnly([{ id: 'tower', title: 'The tower' }]);
        const chapter = (id: string, title: string, flag: string) => ({
            id,
            title,
            steps: [{ id: `${id}-s`, title: 'Go in', text: 'Go in.', done: { flag } }],
        });
        const walk = {
            chapters: [chapter('c', 'The cave', 'in'), chapter('t', 'The tower', 'up')],
        };
        expect(unseenRows({ ...cat, walkthrough: walk })).toEqual([]);
    });

    it('refuses a story naming a variant the catalogue lacks', () => {
        expect(() => unseenRows(pack(handedOver), { variant: 'nope' })).toThrow(/nope/);
    });
});

describe('TEMPLATE-22: the template runs it', () => {
    it('asserts it is empty for every pack and carries no copy of the play', () => {
        const text = fs.readFileSync(path.join(SDK, 'template/plugin/next-step.test.ts'), 'utf8');
        expect(text).toContain('unseenRows');
        expect(text).toContain("from '@mabelguide/sdk/testing'");
        expect(text).not.toMatch(/function (newGame|make|unseenRows)\b/);
    });
});
