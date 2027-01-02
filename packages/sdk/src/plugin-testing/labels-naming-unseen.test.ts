import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue.js';
import type { Condition } from '../condition.js';
import type { NamedSample } from './held-in-sample.js';
import { labelsNamingUnseen } from './labels-naming-unseen.js';
import { newGame } from './play-state.js';

const story = (gte: number): Condition => ({ counter: 'story', gte });

interface Parts {
    choices?: { label: string; revealWhen?: Condition }[];
    /** the same choices above a section of Ref's own in place of the list of enemies */
    inSection?: boolean;
    tabs?: { title: string; revealWhen?: Condition; when?: Condition }[];
}

const pack = ({ choices = [], inSection = false, tabs = [] }: Parts): Catalogue => {
    const withIds = choices.map((choice, index) => ({ id: `c${index}`, ...choice }));
    const filters = choices.length
        ? [{ id: 'where', label: 'Where', choices: withIds }]
        : undefined;
    return {
        items: [],
        counters: [{ id: 'story', label: 'Story' }],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        pinRules: [],
        chips: [],
        conditions: { orrinMet: story(5) },
        reference: [
            {
                id: 'people',
                title: 'People',
                ...(inSection ? { filters } : {}),
                entries: [
                    { id: 'pell', title: 'Pell, a friend' },
                    { id: 'orrin', title: 'Orrin, the twin', revealWhen: { ref: 'orrinMet' } },
                ],
            },
        ],
        ...(inSection || !filters
            ? {}
            : {
                  actorNotes: {
                      file: 'actors.json',
                      reference: { id: 'enemies', title: 'Enemies', filters },
                  },
              }),
        manual: {
            sections: tabs.map((tab, index) => ({
                id: `t${index}`,
                kind: 'people',
                ref: 'people',
                ...tab,
            })),
        },
    };
};

const at = (count: number, areas: Partial<NamedSample> = {}): NamedSample => ({
    name: `story ${count}`,
    state: { ...newGame(pack({})), counters: { story: count } },
    ...areas,
});

describe('TEMPLATE-39: labelsNamingUnseen', () => {
    const towns = { unvisitedAreas: ['Besk'], visitedAreas: ['Arl'] };

    it('names a choice offered while it names a place not visited, and no other', () => {
        const cat = pack({
            choices: [
                { label: 'Arl', revealWhen: story(3) },
                { label: 'Arl to Besk', revealWhen: story(3) },
                { label: 'Besk', revealWhen: story(4) },
            ],
        });
        const found = labelsNamingUnseen(cat, [at(2, towns), at(3, towns)]);
        expect(found.problems).toEqual([
            'story 3: choice enemies/where/c1 "Arl to Besk" names "Besk", which is held back in this state',
        ]);
        expect(found.labels).toBe(2);
        expect(
            labelsNamingUnseen(cat, [at(4, { visitedAreas: ['Arl', 'Besk'] })]).problems,
        ).toEqual([]);
    });

    it('names a person a choice tells before Ref does, above a section’s own list too', () => {
        for (const inSection of [false, true]) {
            const cat = pack({ choices: [{ label: 'Orrin’s men' }], inSection });
            expect(labelsNamingUnseen(cat, [at(4)]).problems).toHaveLength(1);
            expect(labelsNamingUnseen(cat, [at(5)]).problems).toEqual([]);
        }
    });

    it('names a tab, from when the bar lists it', () => {
        const tab = (revealWhen?: Condition) =>
            pack({ tabs: [{ title: 'Orrin', ...(revealWhen ? { revealWhen } : {}) }] });
        expect(labelsNamingUnseen(tab(), [at(4)]).problems).toEqual([
            expect.stringContaining('tab t0 "Orrin" names "Orrin'),
        ]);
        expect(labelsNamingUnseen(tab(story(5)), [at(4)]).labels).toBe(0);
        const elsewhere = pack({ tabs: [{ title: 'Orrin', when: story(9) }] });
        expect(labelsNamingUnseen(elsewhere, [at(4)]).labels).toBe(0);
    });

    it('takes a place’s own longer name as known, and a name allowed from the start', () => {
        const cat = pack({ choices: [{ label: 'Old Besk' }] });
        const beenToOld = { unvisitedAreas: ['Besk'], visitedAreas: ['Old Besk'] };
        expect(labelsNamingUnseen(cat, [at(0, beenToOld)]).problems).toEqual([]);
        const sample = at(0, { unvisitedAreas: ['Besk'] });
        expect(labelsNamingUnseen(cat, [sample]).problems).toHaveLength(1);
        expect(labelsNamingUnseen(cat, [sample], { allowedNames: ['Besk'] }).problems).toEqual([]);
        expect(labelsNamingUnseen(cat, [sample], { level: 'all' }).problems).toEqual([]);
    });

    it('takes a held-back name a visited area has as its own as known (TEMPLATE-39, The Wind Waker’s Tower of the Gods)', () => {
        const cat = pack({ choices: [{ label: 'Orrin' }] });
        expect(labelsNamingUnseen(cat, [at(4)]).problems).toHaveLength(1);
        const found = labelsNamingUnseen(cat, [at(4, { visitedAreas: ['Orrin'] })]);
        expect(found.labels).toBe(1);
        expect(found.problems).toEqual([]);
    });

    it('says so when it found no label', () => {
        expect(labelsNamingUnseen(pack({}), [at(0)]).said).toBe(
            'looked at 1 state and found no drawn choice or tab in them',
        );
    });
});
