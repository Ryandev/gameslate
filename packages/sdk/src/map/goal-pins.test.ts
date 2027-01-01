import { describe, expect, it } from 'vitest';
import { LandmarkSchema } from '../registry-schema.js';
import type { GoalRef, NextGoal } from './goal-pins.js';
import type {
    GoalRef as IndexGoalRef,
    KnownGoalPins,
    NextGoal as IndexNextGoal,
} from '../index.js';
import { goalPinMarked, goalPinProblems, goalPinVisible, knownGoalPins } from './goal-pins.js';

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
    it('treats an undefined Next as nothing (a caller that has none)', () => {
        expect(goalPinVisible({ goal }, undefined)).toBe(false);
        expect(goalPinVisible({}, undefined)).toBe(true);
    });
    for (const row of rows) {
        it(`${row.name}: ${row.shown ? 'drawn' : 'not drawn'}`, () => {
            expect(goalPinVisible(row.pin, row.next)).toBe(row.shown);
        });
    }
});

describe('MAP-425: a goal pin never shows where a held-back goal is', () => {
    it('Next of null (nothing shown) hides every goal pin, whatever its ids', () => {
        const goals: GoalRef[] = [
            goal,
            { locationId: '', pinId: '' },
            { locationId: 'a', pinId: 'b' },
        ];
        for (const g of goals) expect(goalPinVisible({ goal: g }, null)).toBe(false);
    });

    it('a goal pin stays hidden while Next is another goal, so a held-back goal is never shown', () => {
        const heldBack: GoalRef = { locationId: 'castle_keep', pinId: 'throne' };
        expect(goalPinVisible({ goal: heldBack }, { ...goal })).toBe(false);
    });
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

    it('consults every entry for one place, not only the first', () => {
        const split = [
            { locationId: 'castle_keep', pinIds: ['throne'] },
            { locationId: 'castle_keep', pinIds: ['save_room'] },
        ];
        expect(goalPinProblems([{ id: 'ok', goal }], split)).toEqual([]);
    });

    it('an empty known list makes a goal pin a problem, and a goal-less pin none', () => {
        expect(goalPinProblems([{ id: 'p', goal }], [])).toHaveLength(1);
        expect(goalPinProblems([{ id: 'plain' }], [])).toEqual([]);
    });
});

describe('MAP-427: a goal pin that is `always` is drawn anyway and only marked while Next is it', () => {
    const always = { goal: { ...goal, always: true } };
    const plain = { goal };

    it('keeps an optional boolean `always`, and refuses anything else', () => {
        expect(
            LandmarkSchema.parse({ ...base, goal: { ...goal, always: true } }).goal?.always,
        ).toBe(true);
        expect(LandmarkSchema.parse({ ...base, goal }).goal?.always).toBeUndefined();
        expect(
            LandmarkSchema.safeParse({ ...base, goal: { ...goal, always: 'yes' } }).success,
        ).toBe(false);
    });

    const visible: [
        string,
        { goal?: GoalRef & { always?: boolean } },
        NextGoal | null | undefined,
        boolean,
    ][] = [
        ['always, Next matches', always, { ...goal }, true],
        ['always, Next is another goal', always, { locationId: 'x', pinId: 'y' }, true],
        ['always, Next is null', always, null, true],
        ['always, Next is undefined', always, undefined, true],
        ['always false, Next matches', { goal: { ...goal, always: false } }, { ...goal }, true],
        ['always false, Next is null', { goal: { ...goal, always: false } }, null, false],
        ['no always, Next matches', plain, { ...goal }, true],
        ['no always, Next is another goal', plain, { locationId: 'x', pinId: 'y' }, false],
        ['no always, Next is null', plain, null, false],
    ];
    it.each(visible)('goalPinVisible: %s', (_name, pin, next, shown) => {
        expect(goalPinVisible(pin, next)).toBe(shown);
    });

    const marked: [
        string,
        { goal?: GoalRef & { always?: boolean } },
        NextGoal | null | undefined,
        boolean,
    ][] = [
        ['always, Next matches', always, { ...goal }, true],
        ['always, Next is another pin', always, { locationId: 'castle_keep', pinId: 'x' }, false],
        ['always, Next is another place', always, { locationId: 'x', pinId: 'save_room' }, false],
        ['always, Next is null', always, null, false],
        ['always, Next is undefined', always, undefined, false],
        ['no always, Next matches', plain, { ...goal }, true],
        ['no always, Next is another goal', plain, { locationId: 'x', pinId: 'y' }, false],
        ['no always, Next is null', plain, null, false],
        ['no always, Next is undefined', plain, undefined, false],
        ['no goal, Next is a pin', {}, { ...goal }, false],
        ['no goal, Next is null', {}, null, false],
        ['Next has no pin id', always, { locationId: 'castle_keep' }, false],
    ];
    it.each(marked)('goalPinMarked: %s', (_name, pin, next, mark) => {
        expect(goalPinMarked(pin, next)).toBe(mark);
    });
});

describe('MAP-428: the goal-pin functions and types are in the sdk entry', () => {
    it('exports the types: values typed by them compile (`yarn tsc -p tests` fails if one goes)', () => {
        const ref: IndexGoalRef = { locationId: 'a', pinId: 'b', always: true };
        const next: IndexNextGoal = { locationId: 'a' };
        const known: KnownGoalPins = { locationId: 'a', pinIds: ['b'] };
        expect([ref.pinId, next.locationId, known.pinIds]).toEqual(['b', 'a', ['b']]);
    });

    it('exports goalPinVisible, goalPinMarked and goalPinProblems from the index', async () => {
        const sdk = await import('../index.js');
        expect(sdk.goalPinVisible).toBe(goalPinVisible);
        expect(sdk.goalPinMarked).toBe(goalPinMarked);
        expect(sdk.goalPinProblems).toBe(goalPinProblems);
    });
});

describe('MAP-439: the goal pins a walkthrough names', () => {
    const walkthrough = {
        chapters: [
            {
                locationId: 'keep',
                steps: [
                    { pinId: 'save_room' },
                    { pinId: 'tower', locationId: 'clock' },
                    { pinId: 'save_room' },
                    {},
                ],
            },
            { steps: [{ pinId: 'orphan' }, { pinId: 'cellar', locationId: 'keep' }] },
        ],
    };

    it('lists each place its steps name, a step place winning over its chapter place', () => {
        expect(knownGoalPins(walkthrough)).toEqual([
            { locationId: 'keep', pinIds: ['save_room', 'cellar'] },
            { locationId: 'clock', pinIds: ['tower'] },
        ]);
    });

    it('is what a pack checks its goal pins against', () => {
        const known = knownGoalPins(walkthrough);
        const ok = { id: 'a', goal: { locationId: 'clock', pinId: 'tower' } };
        const typo = { id: 'b', goal: { locationId: 'clock', pinId: 'towr' } };
        expect(goalPinProblems([ok], known)).toEqual([]);
        expect(goalPinProblems([typo], known)).toHaveLength(1);
    });
});
