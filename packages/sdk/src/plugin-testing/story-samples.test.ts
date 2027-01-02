import { describe, expect, it } from 'vitest';
import type { Catalogue } from '../catalogue/catalogue.js';
import { labelsNamingUnseen } from './labels-naming-unseen.js';
import { storySamples } from './story-samples.js';

const places = {
    arl: { name: 'Arl', reachedWhen: { flag: 'been_arl' } },
    besk: { name: 'Besk', reachedWhen: { counter: 'story', gte: 2 } },
    cull: { name: 'Cull' },
};

const step = (id: string, locationId: string, gte: number) => ({
    id,
    title: `Do ${id}`,
    text: 'As it says.',
    locationId,
    done: { counter: 'story', gte },
});
type Steps = NonNullable<Catalogue['walkthrough']>['chapters'][number]['steps'];

const pack = (
    steps: Steps = [step('one', 'arl', 1), step('two', 'besk', 2), step('three', 'arl', 3)],
): Catalogue => ({
    items: [],
    counters: [{ id: 'story', label: 'Story' }],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    pinRules: [],
    chips: [],
    reference: [],
    actorNotes: {
        file: 'actors.json',
        reference: {
            id: 'enemies',
            title: 'Enemies',
            filters: [
                {
                    id: 'where',
                    label: 'Where',
                    choices: [
                        {
                            id: 'west',
                            label: 'Arl to Besk',
                            locationId: 'arl',
                            revealWhen: { flag: 'seen_west' },
                        },
                    ],
                },
            ],
        },
    },
    walkthrough: { chapters: [{ id: 'c', title: 'The road', steps }] },
});

describe('TEMPLATE-62: storySamples begins with a brand-new game', () => {
    it('TEMPLATE-62: the first state is a new game at the first step’s place, nothing visited but the start', () => {
        const [first] = storySamples(pack(), places);
        expect(first).toMatchObject({
            name: 'before one',
            state: { locationId: 'arl', counters: { story: 0 }, inventory: [] },
            visitedAreas: ['Arl'],
            unvisitedAreas: ['Besk', 'Cull'],
        });
    });

    it('TEMPLATE-62: a label that names a later area is caught in that first state alone (Sunshine’s airstrip and plaza)', () => {
        const base = pack();
        const wide = {
            ...base,
            actorNotes: {
                file: 'actors.json',
                reference: {
                    id: 'enemies',
                    title: 'Enemies',
                    filters: [
                        {
                            id: 'where',
                            label: 'Where',
                            choices: [{ id: 'all', label: 'Besk', locationIds: ['arl', 'besk'] }],
                        },
                    ],
                },
            },
        };
        const found = labelsNamingUnseen(wide, storySamples(wide, places));
        expect(found.problems).toEqual([
            'before one: choice enemies/where/all "Besk" names "Besk", which is held back in this state',
        ]);
    });
});

describe('TEMPLATE-40: storySamples', () => {
    it('gives the state before each step, in its place, with the areas visited by then', () => {
        const samples = storySamples(pack(), places);
        expect(
            samples.map(({ name, state, unvisitedAreas }) => [
                name,
                state.locationId,
                state.counters?.story,
                unvisitedAreas,
            ]),
        ).toEqual([
            ['before one', 'arl', 0, ['Besk', 'Cull']],
            ['before two', 'besk', 1, ['Cull']],
            ['before three', 'arl', 2, ['Cull']],
        ]);
    });

    it('sets what being in a place marks, so its choice is offered and looked at', () => {
        const samples = storySamples(pack(), places);
        expect(samples[0]?.state.flags).toMatchObject({ been_arl: true, seen_west: true });
        expect(labelsNamingUnseen(pack(), samples).problems).toEqual([
            expect.stringContaining(
                'before one: choice enemies/where/west "Arl to Besk" names "Besk"',
            ),
        ]);
    });

    it('takes a place the registry can’t tell of as reached once its own choice is offered', () => {
        const withChoice = (label: string): Catalogue => {
            const revealWhen = { counter: 'story', gte: 1 };
            const choices = [{ id: 'cull', label, locationId: 'cull', revealWhen }];
            const filters = [{ id: 'where', label: 'Where', choices }];
            const reference = { id: 'enemies', title: 'Enemies', filters };
            return { ...pack(), actorNotes: { file: 'actors.json', reference } };
        };
        const farther = { ...places, dorn: { name: 'Dorn' } };
        const problems = (label: string) =>
            labelsNamingUnseen(withChoice(label), storySamples(withChoice(label), farther))
                .problems;
        expect(problems('Cull')).toEqual([]);
        /* a label shown before its area is reached stays caught (TEMPLATE-56): the choice is offered from story 1, the area
         * reached at its step */
        expect(problems('Cull and beyond').length).toBeGreaterThan(0);
        expect(problems('Cull and Dorn').length).toBeGreaterThan(0);
    });

    it('gives a new game’s state for a pack with no walkthrough', () => {
        const { walkthrough: _, ...rest } = pack();
        expect(storySamples(rest, places)).toMatchObject([
            { name: 'a new game', unvisitedAreas: ['Arl', 'Besk', 'Cull'] },
        ]);
    });

    it('plays each variant a pack declares', () => {
        const variants = [
            { id: 'first', label: 'First quest' },
            { id: 'second', label: 'Second quest' },
        ];
        const samples = storySamples({ ...pack([step('one', 'arl', 1)]), variants }, places);
        expect(samples.map(({ name, state }) => [name, state.variant])).toEqual([
            ['first, before one', 'first'],
            ['second, before one', 'second'],
        ]);
    });

    it('refuses a walk that never starts, and plays the story it is given (TEMPLATE-40, Pikmin)', () => {
        const waits = { ...step('one', 'arl', 1), when: { variant: 'second' } };
        const waiting = pack([waits, step('two', 'besk', 2)]);
        expect(() => storySamples(waiting, places)).toThrow('give the story to play');
        const played = storySamples(waiting, places, { variant: 'second' });
        expect(played.map(({ name }) => name)).toEqual(['before one', 'before two']);
        expect(played[0]?.state.variant).toBe('second');
    });

    it('refuses choices for places it has no names for, since no label could name one (TEMPLATE-40)', () => {
        /* the choice of pack() stands for `arl`: without the registry's places, nothing is unvisited */
        expect(() => storySamples(pack())).toThrow('"arl"');
        expect(() => storySamples(pack(), { cull: { name: 'Cull' } })).toThrow('"arl"');
        expect(storySamples(pack(), places)).not.toHaveLength(0);
    });

    it('refuses a story the catalogue doesn’t know', () => {
        expect(() => storySamples(pack(), places, { variant: 'nope' })).toThrow('no variant');
    });

    it('refuses a walk that stops short, since nothing after it is looked at', () => {
        const stuck = step('stuck', 'arl', 1);
        const held = { ...stuck, done: { all: [stuck.done, { not: stuck.done }] } };
        expect(() => storySamples(pack([held]), places)).toThrow('step stuck stays next');
    });
});
