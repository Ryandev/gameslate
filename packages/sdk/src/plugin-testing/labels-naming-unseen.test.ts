import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue.js';
import type { Condition } from '../condition.js';
import type { NamedSample } from './held-in-sample.js';
import { labelsNamingUnseen } from './labels-naming-unseen.js';
import { newGame } from './play-state.js';

const story = (gte: number): Condition => ({ counter: 'story', gte });

interface Parts {
    choices?: { label: string; revealWhen?: Condition; locationId?: string }[];
    /** a second row of kinds ("Bosses"), which stand for no place and are no row of places */
    kinds?: string[];
    /** missions under a heading the app holds back until its own `revealWhen` */
    headings?: { section: string; revealWhen: Condition }[];
    /** the same choices above a section of Ref's own in place of the list of enemies */
    inSection?: boolean;
    tabs?: { title: string; revealWhen?: Condition; when?: Condition }[];
}

const pack = ({
    choices = [],
    inSection = false,
    tabs = [],
    headings = [],
    kinds = [],
}: Parts): Catalogue => {
    const withIds = choices.map((choice, index) => ({ id: `c${index}`, ...choice }));
    const kindRow = kinds.map((label, index) => ({ id: `k${index}`, label }));
    const filters =
        choices.length || kinds.length
            ? [
                  ...(choices.length ? [{ id: 'where', label: 'Where', choices: withIds }] : []),
                  ...(kinds.length ? [{ id: 'kind', label: 'Kind', choices: kindRow }] : []),
              ]
            : undefined;
    return {
        items: [],
        counters: [{ id: 'story', label: 'Story' }],
        flagSets: [],
        inventoryLayouts: [],
        missions: headings.map(({ section }, index) => ({
            id: `m${index}`,
            title: `Quest ${index}`,
            group: 'side' as const,
            section,
            done: { mission: 'none' },
        })),
        ...(headings.length ? { missionSections: headings } : {}),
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

describe('TEMPLATE-56: a label that names the area it stands for is no leak once that area is reached', () => {
    const areaNames = { arl: 'Arl', besk: 'Besk', fort: 'The Pirates’ Fortress', snow: 'Snowhead' };
    const sample = (areas: Partial<NamedSample> = {}) =>
        at(3, {
            areaNames,
            unvisitedAreas: ['Besk', 'The Pirates’ Fortress', 'Snowhead'],
            visitedAreas: ['Arl'],
            ...areas,
        });

    it('catches a held name equal to a place the choice stands for while that place is not reached', () => {
        const own = pack({
            choices: [{ label: 'Besk', locationId: 'besk', revealWhen: story(3) }],
        });
        expect(labelsNamingUnseen(own, [sample()]).problems).toEqual([
            expect.stringContaining('"Besk" names "Besk"'),
        ]);
        /* reached: the player has been there, so the area's own name is no leak */
        const reached = sample({ visitedAreas: ['Arl', 'Besk'] });
        expect(labelsNamingUnseen(own, [reached]).problems).toEqual([]);
        /* one of two places it stands for, reached, is its own too; a third name in the label is not */
        const two = pack({
            choices: [{ label: 'Besk and Arl', locationId: 'besk', revealWhen: story(3) }],
        });
        expect(labelsNamingUnseen(two, [reached]).problems).toEqual([]);
        const third = pack({
            choices: [{ label: 'Besk and Snowhead', locationId: 'besk', revealWhen: story(3) }],
        });
        expect(labelsNamingUnseen(third, [reached]).problems).toEqual([
            expect.stringContaining('names "Snowhead"'),
        ]);
        /* a choice that names another area still unseen is found, as before */
        const other = pack({
            choices: [{ label: 'Arl to Besk', locationId: 'arl', revealWhen: story(3) }],
        });
        expect(labelsNamingUnseen(other, [sample()]).problems).toEqual([
            expect.stringContaining('"Arl to Besk" names "Besk"'),
        ]);
    });

    it('catches a held name equal to a place the choice opens at: the story shows the choice too', () => {
        const opened = pack({
            choices: [{ label: 'Besk', revealWhen: { any: [{ at: 'besk' }, story(3)] } }],
        });
        expect(labelsNamingUnseen(opened, [sample()]).problems).toEqual([
            expect.stringContaining('"Besk" names "Besk"'),
        ]);
        const reached = sample({ visitedAreas: ['Arl', 'Besk'] });
        expect(labelsNamingUnseen(opened, [reached]).problems).toEqual([]);
    });

    it('still reads typographic quotes and a leading article as the plain ones', () => {
        const fort = pack({
            choices: [
                { label: "Pirates' Fortress", revealWhen: { any: [{ at: 'fort' }, story(3)] } },
            ],
        });
        expect(labelsNamingUnseen(fort, [sample()]).problems).toHaveLength(1);
    });
});

describe('TEMPLATE-57: a tab that is the heading of its own page is no leak', () => {
    const headings = [{ section: 'Extra Fights', revealWhen: story(5) }];

    it('skips a held name that is only a heading equal to the tab, and still catches a title of a thing', () => {
        const heading = pack({ headings, tabs: [{ title: 'Extra fights' }] });
        const found = labelsNamingUnseen(heading, [at(4)]);
        expect(found.labels).toBe(1);
        expect(found.problems).toEqual([]);
        /* a tab that adds a name to the heading is not excused */
        const more = pack({ headings, tabs: [{ title: 'Extra fights, and Orrin' }] });
        expect(labelsNamingUnseen(more, [at(4)]).problems).toHaveLength(1);
        /* the title of a Ref entry is a thing, not a heading: the tab "Orrin" is still caught (TEMPLATE-39) */
        const person = pack({ headings, tabs: [{ title: 'Orrin' }] });
        expect(labelsNamingUnseen(person, [at(4)]).problems).toHaveLength(1);
        /* a heading named by a different tab is not the tab's own */
        const other = pack({ headings, tabs: [{ title: 'Fights of Extra Fights' }] });
        expect(labelsNamingUnseen(other, [at(4)]).problems).toHaveLength(1);
    });

    it('catches a tab whose title is also the name of a place', () => {
        const fights = pack({ headings, tabs: [{ title: 'Extra fights' }] });
        const unvisited = at(4, { unvisitedAreas: ['Extra Fights'] });
        expect(labelsNamingUnseen(fights, [unvisited]).problems).toEqual([
            expect.stringContaining('tab t0 "Extra fights" names "Extra Fights"'),
        ]);
        const named = at(4, { areaNames: { ef: 'Extra Fights' } });
        expect(labelsNamingUnseen(fights, [named]).problems).toHaveLength(1);
    });
});

describe('TEMPLATE-58: the choices that stand for no place are told', () => {
    it('lists each drawn choice with no place, once, and names a town the places give', () => {
        const cat = pack({
            choices: [
                { label: 'Kalm to Junon' },
                { label: 'Arl', locationId: 'arl' },
                { label: 'Hidden one', revealWhen: story(9) },
            ],
            kinds: ['Bosses'],
        });
        const sample = at(0, { areaNames: { arl: 'Arl' }, unvisitedAreas: ['Kalm', 'Junon'] });
        const found = labelsNamingUnseen(cat, [sample, { ...sample, name: 'again' }]);
        /* a row of kinds has no place to stand for: "Bosses" is not told */
        expect(found.unplaced).toEqual(['choice enemies/where/c0 "Kalm to Junon"']);
        /* the town is nameable once its place is given: Kalm is held back in both states */
        expect(found.problems).toEqual([
            'story 0: choice enemies/where/c0 "Kalm to Junon" names "Kalm", which is held back in this state',
            'again: choice enemies/where/c0 "Kalm to Junon" names "Kalm", which is held back in this state',
        ]);
        const none = labelsNamingUnseen(cat, [at(0)]);
        expect(none.problems).toEqual([]);
        expect(none.unplaced).toEqual(found.unplaced);
    });
});
