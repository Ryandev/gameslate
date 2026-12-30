import {
    createEvaluationContext,
    type Condition,
    type GameManifest,
    type Walkthrough,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import {
    nextGoal,
    nextNaming,
    nextNamingAnywhere,
    nextPinId,
    type NextPinAsk,
} from './nextMark.js';

/* MAP-388, MAP-391, MAP-392, MAP-393: which pin NEXT's step marks on the Map. */

const walkthrough: Walkthrough = {
    chapters: [
        {
            id: 'forest',
            title: 'Kokiri Forest',
            steps: [
                { id: 'sword', title: 'Get the sword', text: 'Crawl.', done: { has: 'sword' } },
                {
                    id: 'shield',
                    title: 'Get the shield',
                    text: 'Buy it.',
                    done: { has: 'shield' },
                    pinId: 'shield_chest',
                },
            ],
        },
        {
            id: 'deku',
            title: 'Inside the Deku Tree',
            locationId: 'deku_tree',
            steps: [
                {
                    id: 'slingshot',
                    title: 'Find the Slingshot',
                    text: 'Upstairs.',
                    done: { has: 'slingshot' },
                    pinId: 'chest_1',
                },
            ],
        },
    ],
};

const catalogue = packData({
    items: [
        { id: 'sword', label: 'Kokiri Sword' },
        { id: 'shield', label: 'Deku Shield' },
        { id: 'slingshot', label: 'Slingshot' },
    ],
}).catalogue;

const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: { deku_tree: { name: 'Deku Tree' }, cellar: { name: 'Shadow Cellar' } },
    items: {},
};

function ask(over: { inventory?: string[]; wt?: Walkthrough; place?: string } = {}): NextPinAsk {
    const s = state({ inventory: over.inventory ?? ['sword'], locationId: 'deku_tree' });
    return {
        walkthrough: over.wt ?? walkthrough,
        shuffling: 'plain',
        state: s,
        ctx: createEvaluationContext(catalogue, s),
        scope: scopeAt('found', { catalogue, state: s, manifest }),
        shownLocationId: over.place ?? 'deku_tree',
    };
}

describe('MAP-388: the pin of the step NEXT shows', () => {
    it('is the next step’s pin, in the place the step is in', () => {
        expect(nextPinId(ask({ inventory: ['sword', 'shield'] }))).toBe('chest_1');
    });

    it('follows NEXT: the first step not done, whatever pin a later step has', () => {
        expect(nextPinId(ask({ inventory: ['sword'] }))).toBe('shield_chest');
        expect(nextPinId(ask({ inventory: [] }))).toBeNull();
    });
});

describe('SPOILERS-66: Next names the pin with the step’s own title', () => {
    it('is read from the walkthrough, where nextPinId finds the pin', () => {
        expect(nextNaming(ask({ inventory: ['sword', 'shield'] }))).toEqual({
            pinId: 'chest_1',
            title: 'Find the Slingshot',
            placeId: 'deku_tree',
        });
        expect(nextNaming(ask({ inventory: ['sword'] }))?.title).toBe('Get the shield');
    });
    it('is none where there is no pin to mark', () => {
        expect(nextNaming(ask({ inventory: [] }))).toBeNull();
        expect(nextNaming(ask({ inventory: ['sword', 'shield'], place: 'cellar' }))).toBeNull();
    });
});

describe('MAP-391: a step in another place is marked on that place’s map', () => {
    it('marks nothing on a map of another place than its chapter’s', () => {
        expect(nextPinId(ask({ inventory: ['sword', 'shield'], place: 'cellar' }))).toBeNull();
    });

    it('marks a step with no place of its own on the place the Map shows', () => {
        const a = ask({ inventory: ['sword'], wt: { chapters: [walkthrough.chapters[0]!] } });
        expect(nextPinId({ ...a, shownLocationId: 'anywhere' })).toBe('shield_chest');
    });
});

describe('MAP-392: it says no more than NEXT does', () => {
    const marked = ask({ inventory: ['sword', 'shield'] });

    it.each<[string, Partial<NextPinAsk>]>([
        ['no walkthrough', { walkthrough: undefined }],
        ['no game state', { state: null }],
        ['no evaluation context', { ctx: null }],
        ['a shuffled run', { shuffling: 'shuffled' }],
        ['a run the pack does not know', { shuffling: 'unknown' }],
    ])('marks nothing with %s', (_name, over) => {
        expect(nextPinId(marked)).toBe('chest_1');
        expect(nextPinId({ ...marked, ...over })).toBeNull();
    });

    it('marks nothing when every step is done', () => {
        expect(nextPinId(ask({ inventory: ['sword', 'shield', 'slingshot'] }))).toBeNull();
    });

    it.each(['masked', 'withheld'] as const)(
        'marks nothing when the level draws the step as %s',
        view => {
            /* a step NEXT shows is reached, which every level draws: the level is stood in for */
            const a = ask({ inventory: ['sword', 'shield'] });
            expect(nextPinId({ ...a, scope: { ...a.scope, view: () => 'shown' } })).toBe('chest_1');
            expect(nextPinId({ ...a, scope: { ...a.scope, view: () => view } })).toBeNull();
        },
    );
});

describe('MISSIONS-68: a step of another story is never marked', () => {
    const [forest] = walkthrough.chapters;
    const stories = (when: Condition): Walkthrough => ({
        chapters: forest
            ? [{ ...forest, steps: forest.steps.map(s => (s.pinId ? { ...s, when } : s)) }]
            : [],
    });
    const marks = (when: Condition) => {
        const asked = ask({ inventory: ['sword'], wt: stories(when) });
        return [nextPinId(asked), nextNaming(asked)?.title, nextNamingAnywhere(asked)?.title];
    };
    it('nor named, while its when is unmet or unread', () => {
        expect(marks({ has: 'sword' })).toEqual([
            'shield_chest',
            'Get the shield',
            'Get the shield',
        ]);
        expect(marks({ has: 'slingshot' })).toEqual([null, undefined, undefined]);
        expect(marks({ flag: 'never_read' })).toEqual([null, undefined, undefined]);
    });

    it('MISSIONS-70: nor a later step that is there, while one before it is unread', () => {
        const mark = (when: Condition) =>
            nextPinId(
                ask({
                    inventory: ['sword'],
                    wt: { chapters: [...stories(when).chapters, ...walkthrough.chapters.slice(1)] },
                }),
            );
        expect(mark({ has: 'sword' })).toBe('shield_chest');
        expect(mark({ has: 'slingshot' })).toBe('chest_1');
        expect(mark({ flag: 'never_read' })).toBeNull();
    });
});

describe('MAP-393: a step with no pin marks nothing', () => {
    it('is null for the step the Slingshot chapter holds without a pin', () => {
        const bare: Walkthrough = {
            chapters: [
                {
                    id: 'c',
                    title: 'C',
                    locationId: 'deku_tree',
                    steps: [{ id: 's', title: 'Wait', text: 'Wait.', done: { has: 'slingshot' } }],
                },
            ],
        };
        expect(nextPinId(ask({ wt: bare }))).toBeNull();
    });
});

describe('MAP-440: what NEXT names for the goal pins', () => {
    it('is the step’s place (its own, else its chapter’s) and pin, on any place shown', () => {
        const a = ask({ inventory: ['sword', 'shield'], place: 'cellar' });
        expect(nextGoal(a)).toEqual({ locationId: 'deku_tree', pinId: 'chest_1' });
        expect(nextPinId(a)).toBeNull();
    });

    it('is nothing for a step with no pin or no place, and where NEXT shows nothing', () => {
        /* the sword step has no pin; the forest chapter has no place of its own */
        expect(nextGoal(ask({ inventory: [] }))).toBeNull();
        expect(nextGoal(ask({ inventory: ['sword'] }))).toBeNull();
        expect(nextGoal(ask({ inventory: ['sword', 'shield', 'slingshot'] }))).toBeNull();
        expect(
            nextGoal({ ...ask({ inventory: ['sword', 'shield'] }), walkthrough: undefined }),
        ).toBeNull();
        expect(
            nextGoal({ ...ask({ inventory: ['sword', 'shield'] }), shuffling: 'shuffled' }),
        ).toBeNull();
    });

    it.each(['masked', 'withheld'] as const)(
        'is nothing where the level draws the step as %s',
        view => {
            const a = ask({ inventory: ['sword', 'shield'] });
            expect(nextGoal({ ...a, scope: { ...a.scope, view: () => 'shown' } })).not.toBeNull();
            expect(nextGoal({ ...a, scope: { ...a.scope, view: () => view } })).toBeNull();
        },
    );
});

describe('SPOILERS-74: Next is named wherever its step is', () => {
    it('names the step of another place than the one shown', () => {
        const a = ask({ inventory: ['sword', 'shield'], place: 'cellar' });
        expect(nextNaming(a)).toBeNull();
        expect(nextNamingAnywhere(a)).toEqual({
            pinId: 'chest_1',
            title: 'Find the Slingshot',
            placeId: 'deku_tree',
        });
    });
    it('names the step here as nextNaming does', () => {
        const a = ask({ inventory: ['sword', 'shield'] });
        expect(nextNamingAnywhere(a)).toEqual(nextNaming(a));
    });
    it("SPOILERS-75: a step with no place of its own is read in the player's, or the one shown", () => {
        const a = { ...ask({ inventory: ['sword'] }), shownLocationId: 'cellar' };
        expect(nextNamingAnywhere(a)?.pinId).toBe('shield_chest');
        expect(nextNamingAnywhere(a)?.placeId).toBe('deku_tree');
        expect(nextNaming(a)?.placeId).toBe('cellar');
    });
    it('SPOILERS-76: is none where the level withholds the step, in any place', () => {
        const a = ask({ inventory: ['sword', 'shield'] });
        const withheld = { ...a, scope: { ...a.scope, view: () => 'withheld' as const } };
        expect(nextNaming(withheld)).toBeNull();
        expect(nextNamingAnywhere(withheld)).toBeNull();
    });
    it('is none where there is no pin to name', () => {
        expect(nextNamingAnywhere(ask({ inventory: [] }))).toBeNull();
    });
});
