import { describe, expect, it } from 'vitest';
import { LandmarkSchema } from '../registry.js';
import { minSdkProblem } from '../plugin-package/min-sdk.js';
import type { GoalRef, NextGoal } from './goal-pins.js';
import { goalPinProblems, goalPinVisible } from './goal-pins.js';

const goal: GoalRef = { locationId: 'castle_keep', pinId: 'save_room' };
const base = { id: 'p1', label: 'Save room', world: [0, 0, 0] };

describe('MAP-420: a registry pin may name the goal it stands for', () => {
    it('keeps an optional goal, and a pin without one reads as before', () => {
        expect(LandmarkSchema.parse({ ...base, goal }).goal).toEqual(goal);
        expect(LandmarkSchema.parse(base).goal).toBeUndefined();
    });

    it('refuses an empty place or pin id', () => {
        const noPlace = { ...base, goal: { ...goal, locationId: '' } };
        const noPin = { ...base, goal: { ...goal, pinId: '' } };
        expect(LandmarkSchema.safeParse(noPlace).success).toBe(false);
        expect(LandmarkSchema.safeParse(noPin).success).toBe(false);
    });
});

describe('MAP-421, MAP-422: a goal pin is drawn only while Next is that goal', () => {
    const rows: { name: string; pin: { goal?: GoalRef }; next: NextGoal | null; shown: boolean }[] =
        [
            {
                name: 'no goal, Next is a pin',
                pin: {},
                next: { locationId: 'a', pinId: 'b' },
                shown: true,
            },
            { name: 'no goal, Next is nothing', pin: {}, next: null, shown: true },
            { name: 'goal and Next matches', pin: { goal }, next: { ...goal }, shown: true },
            {
                name: 'Next is another pin',
                pin: { goal },
                next: { locationId: 'castle_keep', pinId: 'x' },
                shown: false,
            },
            {
                name: 'Next is another place',
                pin: { goal },
                next: { locationId: 'x', pinId: 'save_room' },
                shown: false,
            },
            { name: 'Next is null', pin: { goal }, next: null, shown: false },
            {
                name: 'Next has no pin id',
                pin: { goal },
                next: { locationId: 'castle_keep' },
                shown: false,
            },
            {
                name: 'Next has no place',
                pin: { goal },
                next: { pinId: 'save_room' },
                shown: false,
            },
        ];
    for (const row of rows) {
        it(`${row.name}: ${row.shown ? 'drawn' : 'not drawn'}`, () => {
            expect(goalPinVisible(row.pin, row.next)).toBe(row.shown);
        });
    }
});

describe('MAP-423: a goal that names no known goal pin is a problem', () => {
    const known = [{ locationId: 'castle_keep', pinIds: ['save_room', 'throne'] }];

    it('lists a typo and an unknown place, and says nothing for a good goal or no goal', () => {
        const pins = [
            { id: 'ok', goal },
            { id: 'typo', goal: { locationId: 'castle_keep', pinId: 'save_rom' } },
            { id: 'nowhere', goal: { locationId: 'moat', pinId: 'save_room' } },
            { id: 'plain' },
        ];
        const problems = goalPinProblems(pins, known);
        expect(problems).toHaveLength(2);
        expect(problems[0]).toContain('typo');
        expect(problems[0]).toContain('save_rom');
        expect(problems[1]).toContain('nowhere');
        expect(problems[1]).toContain('moat');
    });

    it('is empty with nothing to check', () => {
        expect(goalPinProblems([], known)).toEqual([]);
    });
});

describe('MAP-424: a plugin using goal needs the sdk that keeps it', () => {
    it('a core before sdk 0.42.0 is refused a plugin whose minSdk is 0.42.0', () => {
        expect(minSdkProblem({ minSdk: '0.42.0' }, '0.41.0')).not.toBeNull();
        expect(minSdkProblem({ minSdk: '0.42.0' }, '0.42.0')).toBeNull();
    });
});
