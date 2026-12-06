import { describe, expect, it } from 'vitest';
import type { Catalogue, CatalogueMission } from './catalogue.js';
import {
    applyMissionLabels,
    createPackViewContext,
    MissionLabelsFileSchema,
} from './mission-labels.js';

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
        const out = applyMissionLabels(catalogue, { 'c1.s2': 'Shoot to the Island' });
        expect(out.missions.map(m => m.title)).toEqual(['Star 1', 'Shoot to the Island']);
        expect(out.missions[1]).toEqual({ ...catalogue.missions[1], title: 'Shoot to the Island' });
    });

    /* the player hasn't built yet: the committed, numbered title is the real value */
    it('keeps the catalogue titles when nothing was extracted', () => {
        expect(applyMissionLabels(catalogue, {})).toEqual(catalogue);
    });

    it('refuses a label for a mission the catalogue does not have', () => {
        expect(() => applyMissionLabels(catalogue, { 'c9.s1': 'Gone', 'c1.s1': 'x' })).toThrow(
            /missions the pack doesn't have: c9\.s1/,
        );
    });
});

describe('createPackViewContext', () => {
    const context = createPackViewContext(catalogue, { 'c1.s1': 'Big Bob-omb' });

    it('names a mission by its label, else its catalogue title', () => {
        expect(context.missionTitle('c1.s1')).toBe('Big Bob-omb');
        expect(context.missionTitle('c1.s2')).toBe('Star 2');
        expect(context.missionLabels).toEqual({ 'c1.s1': 'Big Bob-omb' });
    });

    it('throws for a mission id the catalogue does not have', () => {
        expect(() => context.missionTitle('nope')).toThrow(/no mission "nope"/);
    });

    it('refuses labels for unknown missions up front', () => {
        expect(() => createPackViewContext(catalogue, { nope: 'x' })).toThrow(/nope/);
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
