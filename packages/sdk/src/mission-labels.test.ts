import { describe, expect, it } from 'vitest';
import type { CatalogueMission } from './catalogue/missions-schema.js';
import type { Catalogue } from './catalogue/catalogue-schema.js';
import {
    ambiguousMissionLabels,
    applyMissionLabels,
    createPackViewContext,
    unknownMissionLabels,
} from './mission-labels.js';
import { MissionLabelsFileSchema } from './mission-labels-schema.js';

const mission = (id: string, title: string): CatalogueMission => ({
    id,
    title,
    group: 'main',
    done: { flag: id },
});

const catalogue: Catalogue = {
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [mission('c1.s1', 'Star 1'), mission('c1.s2', 'Star 2')],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
};

describe('applyMissionLabels', () => {
    it('puts each label over its mission title and keeps the rest of the mission', () => {
        const out = applyMissionLabels(catalogue, { 'c1.s2': 'Over the Reef' });
        expect(out.missions.map(m => m.title)).toEqual(['Star 1', 'Over the Reef']);
        expect(out.missions[1]).toEqual({ ...catalogue.missions[1], title: 'Over the Reef' });
    });

    /* the player hasn't built yet: the committed, numbered title is the real value */
    it('keeps the catalogue titles when nothing was extracted', () => {
        expect(applyMissionLabels(catalogue, {})).toEqual(catalogue);
    });

    it('refuses a label for a mission the catalogue does not have', () => {
        expect(() => applyMissionLabels(catalogue, { 'c9.s1': 'Gone', 'c1.s1': 'x' })).toThrow(
            /missions or steps the pack doesn't have: c9\.s1/,
        );
    });
});

describe('createPackViewContext', () => {
    const context = createPackViewContext(catalogue, { 'c1.s1': 'Lantern Peak' });

    it('names a mission by its label, else its catalogue title', () => {
        expect(context.missionTitle('c1.s1')).toBe('Lantern Peak');
        expect(context.missionTitle('c1.s2')).toBe('Star 2');
        expect(context.missionLabels).toEqual({ 'c1.s1': 'Lantern Peak' });
    });

    it('throws for a mission id the catalogue does not have', () => {
        expect(() => context.missionTitle('nope')).toThrow(/no mission "nope"/);
    });

    it('refuses labels for unknown missions up front', () => {
        expect(() => createPackViewContext(catalogue, { nope: 'x' })).toThrow(/nope/);
    });
});

describe("MISSIONS-32: the context carries the locations' names", () => {
    it('names a location, and says undefined for one with no name', () => {
        const context = createPackViewContext(catalogue, {}, { map07: 'Central Processing' });
        expect(context.locationName('map07')).toBe('Central Processing');
        expect(context.locationName('map08')).toBeUndefined();
        expect(context.locationNames).toEqual({ map07: 'Central Processing' });
    });

    it('is not fooled by a name that is an Object.prototype member', () => {
        const context = createPackViewContext(catalogue, {}, {});
        expect(context.locationName('constructor')).toBeUndefined();
        expect(context.locationName('toString')).toBeUndefined();
    });

    it('has no names before a build', () => {
        const context = createPackViewContext(catalogue, {});
        expect(context.locationNames).toEqual({});
        expect(context.locationName('map07')).toBeUndefined();
    });
});

describe('MissionLabelsFileSchema', () => {
    it('reads the file the core writes, and nothing else', () => {
        const file = { schemaVersion: 1, missions: { a: 'x' } };
        expect(MissionLabelsFileSchema.parse(file)).toEqual(file);
        expect(MissionLabelsFileSchema.safeParse({ missions: { a: 'x' } }).success).toBe(false);
        expect(MissionLabelsFileSchema.safeParse({ ...file, schemaVersion: 2 }).success).toBe(
            false,
        );
        expect(MissionLabelsFileSchema.safeParse({ ...file, extra: 1 }).success).toBe(false);
    });
});

/* MISSIONS-29, MISSIONS-30: a label may name a step */
describe('step labels', () => {
    const withSteps: Catalogue = {
        ...catalogue,
        missions: [
            {
                ...mission('c1.s1', 'Star 1'),
                steps: [
                    { id: 'c1.s1.a', label: 'Clear the stage fast', done: { flag: 'a' } },
                    { id: 'c1.s1.b', label: 'Find the emblem', done: { flag: 'b' } },
                ],
            },
            mission('c1.s2', 'Star 2'),
        ],
    };

    it('MISSIONS-29: puts a label over its step and leaves the mission title and other steps', () => {
        const out = applyMissionLabels(withSteps, { 'c1.s1.a': 'Clear it under 1:30' });
        expect(out.missions[0]?.title).toBe('Star 1');
        expect(out.missions[0]?.steps?.map(s => s.label)).toEqual([
            'Clear it under 1:30',
            'Find the emblem',
        ]);
        expect(out.missions[0]?.steps?.[0]?.done).toEqual({ flag: 'a' });
    });

    it('MISSIONS-29: labels a mission and its step together', () => {
        const out = applyMissionLabels(withSteps, {
            'c1.s1': 'Emerald Coast',
            'c1.s1.b': 'Emblem',
        });
        expect(out.missions[0]?.title).toBe('Emerald Coast');
        expect(out.missions[0]?.steps?.[1]?.label).toBe('Emblem');
    });

    it('MISSIONS-30: refuses a label naming no mission and no step', () => {
        expect(() => applyMissionLabels(withSteps, { 'c1.s1.z': 'Gone' })).toThrow(/c1\.s1\.z/);
    });

    it('MISSIONS-30: names no step the catalogue lacks (the pack contract)', () => {
        expect(unknownMissionLabels(withSteps, { 'c1.s1.a': 'x', 'c1.s1.q': 'y' })).toEqual([
            'c1.s1.q',
        ]);
    });

    it('MISSIONS-30: refuses an id that names a mission and a step, or steps of two missions', () => {
        const twice: Catalogue = {
            ...withSteps,
            missions: [
                ...withSteps.missions.slice(0, 1),
                {
                    ...mission('c1.s2', 'Star 2'),
                    steps: [{ id: 'c1.s1.a', label: 'Again', done: { flag: 'c' } }],
                },
                { ...mission('c1.s1.b', 'Clash'), steps: [] },
            ],
        };
        expect(
            ambiguousMissionLabels(twice, { 'c1.s1.a': 'x', 'c1.s1.b': 'y', 'c1.s2': 'z' }),
        ).toEqual(['c1.s1.a', 'c1.s1.b']);
        expect(() => applyMissionLabels(twice, { 'c1.s1.a': 'x' })).toThrow(/more than one/);
        expect(() => createPackViewContext(twice, { 'c1.s1.b': 'x' })).toThrow(/more than one/);
    });

    it('MISSIONS-29: stepText gives a step as shown, its label else its committed text', () => {
        const context = createPackViewContext(withSteps, { 'c1.s1.a': 'Clear it under 1:30' });
        expect(context.stepText('c1.s1', 'c1.s1.a')).toBe('Clear it under 1:30');
        expect(context.stepText('c1.s1', 'c1.s1.b')).toBe('Find the emblem');
        expect(() => context.stepText('c1.s1', 'nope')).toThrow(
            /no step "nope" in mission "c1.s1"/,
        );
        expect(() => context.stepText('c9', 'c1.s1.a')).toThrow(/no mission "c9"/);
    });
});
