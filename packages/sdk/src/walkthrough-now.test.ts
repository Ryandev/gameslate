import { describe, expect, it } from 'vitest';
import { checkCatalogue, type Catalogue } from './catalogue/catalogue-schema.js';
import type { Condition } from './condition.js';
import { getChapterStatus } from './guide.js';
import { WalkthroughSchema, type Walkthrough, type WalkthroughStep } from './guide-schema.js';
import { findNextStep, walkthroughUnread } from './next-step.js';
import { spoilerProblems, unseenNames } from './spoilers.js';
import type { GameState } from './types-schema.js';
import { walkthroughNow } from './walkthrough-now.js';
import { walkthroughReach } from './walkthrough-reach.js';

/* A made-up game of two stories, the first's and the second's steps side by side */
const FIRST: Condition = { variant: 'first' };
const SECOND: Condition = { variant: 'second' };

const step = (id: string, over: Partial<WalkthroughStep> = {}): WalkthroughStep => ({
    id,
    title: `Do ${id}`,
    text: 'Do it.',
    done: { flag: id },
    ...over,
});

const walkthrough: Walkthrough = WalkthroughSchema.parse({
    chapters: [
        { id: 'prison', title: 'The prison', when: SECOND, steps: [step('cell')] },
        {
            id: 'town',
            title: 'The town',
            steps: [
                step('bell', { when: SECOND }),
                step('well', { when: FIRST }),
                step('gate'),
                step('rest', { when: SECOND, done: undefined }),
            ],
        },
        { id: 'tower', title: 'The tower', steps: [step('stairs', { when: SECOND })] },
        { id: 'end', title: 'The end', steps: [step('crown')] },
    ],
});

const IDS = ['cell', 'bell', 'well', 'gate', 'stairs', 'crown'];
const at = (
    variant: string | undefined,
    done: string[] = [],
    unread: string[] = [],
): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'town',
    position: null,
    ...(variant === undefined ? {} : { variant }),
    inventory: [],
    objectives: {},
    flags: Object.fromEntries(
        IDS.filter(id => !unread.includes(id)).map(id => [id, done.includes(id)]),
    ),
    counters: {},
});
const idsNow = (s: GameState) =>
    walkthroughNow(walkthrough, s, {}).chapters.map(c => [c.id, ...c.steps.map(st => st.id)]);

describe('MISSIONS-67, MISSIONS-69: a walkthrough has the steps of the story played', () => {
    it('leaves out the other story’s steps and chapters, and a chapter left with no step', () => {
        expect(idsNow(at('first'))).toEqual([
            ['town', 'well', 'gate'],
            ['end', 'crown'],
        ]);
        expect(idsNow(at('second'))).toEqual([
            ['prison', 'cell'],
            ['town', 'bell', 'gate', 'rest'],
            ['tower', 'stairs'],
            ['end', 'crown'],
        ]);
    });

    it('a done step of another story isn’t there either, so a chapter is done without it', () => {
        const s = at('first', ['well', 'gate', 'bell']);
        const town = walkthroughNow(walkthrough, s, {}).chapters.find(c => c.id === 'town');
        expect(town?.steps.map(st => st.id)).toEqual(['well', 'gate']);
        expect(town && getChapterStatus(town, s, {})).toBe('done');
    });

    it('gives the same chapters when asked again, and the same object with nothing left out', () => {
        const now = walkthroughNow(walkthrough, at('first'), {});
        expect(walkthroughNow(now, at('first'), {})).toBe(now);
        const plain: Walkthrough = { chapters: [{ id: 'a', title: 'A', steps: [step('gate')] }] };
        expect(walkthroughNow(plain, at(undefined), {})).toBe(plain);
    });
});

describe('MISSIONS-68: Next is a step that is there', () => {
    const nextAt = (s: GameState) => findNextStep(walkthrough, s, {});

    it.each<[string, string, string[], string | undefined]>([
        ['passes the other story’s chapter and step', 'first', [], 'well'],
        ['starts the other story in its own chapter', 'second', [], 'cell'],
        ['is not held up by a chapter with nothing in it', 'first', ['well', 'gate'], 'crown'],
        ['asks for that chapter in its own story', 'second', ['cell', 'bell', 'gate'], 'stairs'],
        ['ends where its own story does', 'first', ['well', 'gate', 'crown'], undefined],
    ])('%s', (_name, variant, done, next) => {
        expect(nextAt(at(variant, done))?.step.id).toBe(next);
    });

    it('goes past no step of another story', () => {
        const past = (s: GameState) => nextAt(s)?.passedOver.map(st => st.id);
        expect(past(at('second', ['cell', 'bell', 'gate']))).toEqual(['rest']);
        expect(past(at('first', ['well', 'gate']))).toEqual([]);
    });

    it('has the reached chapters and steps of the story played only', () => {
        const reach = walkthroughReach(walkthrough, at('first', ['well', 'bell']), {});
        expect([reach.step('well'), reach.step('gate'), reach.step('crown')]).toEqual([
            'met',
            'met',
            'unmet',
        ]);
        expect([reach.step('bell'), reach.chapter('prison')]).toEqual(['unknown', 'unknown']);
        expect(reach.chapter('town')).toBe('met');
    });
});

describe('MISSIONS-70: a story that can’t be read yet', () => {
    it('leaves out what waits for a story, rather than show every story’s', () => {
        expect(idsNow(at(undefined))).toEqual([
            ['town', 'gate'],
            ['end', 'crown'],
        ]);
    });

    it.each<[string, string[], string | undefined]>([
        ['nothing done', [], undefined],
        ['the story’s step just before a later shared one', ['gate'], undefined],
        ['every shared step done', ['gate', 'crown'], undefined],
        ['only the end done, out of order', ['crown'], undefined],
    ])('names no next step while one of an unread story may be: %s', (_name, done, next) => {
        expect(findNextStep(walkthrough, at(undefined, done), {})?.step.id).toBe(next);
    });

    const [, town, , end] = walkthrough.chapters;
    const behind: Walkthrough = {
        chapters: town && end ? [{ ...town, steps: town.steps.slice(0, 3) }, end] : [],
    };
    it('names the next step when every one that can’t be read is behind the furthest done', () => {
        expect(findNextStep(behind, at(undefined, ['gate']), {})?.step.id).toBe('crown');
    });

    it('an optional chapter of an unread story holds up only what comes after it', () => {
        const [prison] = walkthrough.chapters;
        const aside: Walkthrough = {
            chapters: prison && end ? [{ ...prison, optional: true }, end] : [],
        };
        expect(findNextStep(aside, at(undefined), {})?.step.id).toBe('crown');
        expect(walkthroughUnread(aside, at(undefined, ['crown']), {})).toBe(true);
    });

    it('a detour done says nothing about the story', () => {
        const detour = { id: 'isle', title: 'The isle', optional: true, steps: [step('stairs')] };
        const w: Walkthrough = {
            chapters: end
                ? [{ id: 'a', title: 'A', steps: [step('bell', { when: FIRST })] }, detour, end]
                : [],
        };
        expect(findNextStep(w, at(undefined, ['stairs']), {})).toBeNull();
    });

    it('has reached what is up to the furthest step known done, and no later chapter', () => {
        const reach = walkthroughReach(walkthrough, at(undefined, ['gate']), {});
        expect([reach.step('gate'), reach.step('crown')]).toEqual(['met', 'unmet']);
        expect([reach.chapter('town'), reach.chapter('end')]).toEqual(['met', 'unmet']);
        const start = walkthroughReach(walkthrough, at(undefined), {});
        expect([start.chapter('town'), start.chapter('end')]).toEqual(['unmet', 'unmet']);
        const title = walkthroughReach(walkthrough, at(undefined, [], IDS), {});
        expect([title.chapter('town'), title.step('gate')]).toEqual(['unknown', 'unknown']);
    });

    it.each([undefined, true])(
        'has reached an unrecorded step before it too (optional: %s)',
        optional => {
            const steps = [step('rest', { done: undefined }), step('gate')];
            const unread = { id: 'b', title: 'B', when: FIRST, optional, steps: [step('well')] };
            const w: Walkthrough = { chapters: [{ id: 'a', title: 'A', steps }, unread] };
            const reach = walkthroughReach(w, at(undefined, ['gate']), {});
            expect(reach.step('rest')).toBe('met');
        },
    );

    const waits: Walkthrough = {
        chapters: [{ id: 'a', title: 'A', when: FIRST, steps: [step('well')] }],
    };
    const waitsLate: Walkthrough = {
        chapters: [
            { id: 'a', title: 'A', steps: [step('bell', { when: FIRST }), step('gate')] },
            { id: 'b', title: 'B', steps: [step('crown', { when: FIRST, done: undefined })] },
        ],
    };
    const early: Walkthrough = {
        chapters: [{ id: 'a', title: 'A', steps: [step('bell', { when: FIRST }), step('gate')] }],
    };
    it.each<[string, Walkthrough, GameState, boolean]>([
        ['its chapter’s story unread', waits, at(undefined), true],
        ['its chapter’s story another', waits, at('second'), false],
        ['a last step’s story unread', waitsLate, at(undefined, ['gate']), true],
        ['only one before progress unread', early, at(undefined, ['gate']), false],
        ['a step’s done unread', waits, at('first', [], ['well']), true],
        ['another story’s done unread', waits, at('second', [], ['well']), false],
        ['everything read and done', waits, at('first', ['well']), false],
        ['everything read, one to do', waits, at('first'), false],
    ])('%s', (_name, w, s, unread) => {
        expect(walkthroughUnread(w, s, {})).toBe(unread);
    });
});

const base: Catalogue = {
    items: [],
    counters: [],
    flagSets: [],
    inventoryLayouts: [],
    missions: [],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
};

describe('MISSIONS-71: what a left-out chapter’s title and a story’s own text give away', () => {
    const twoTitles = (second: string, first = 'The harbour'): Catalogue => ({
        ...base,
        walkthrough: {
            chapters: [
                { id: 'mine', title: first, when: FIRST, steps: [step('well')] },
                { id: 'theirs', title: second, when: SECOND, steps: [step('cell')] },
            ],
        },
    });
    const kept = (
        cat: Catalogue,
        level: 'found' | 'left' | 'all',
        done: string[] = [],
        over: Partial<GameState> = {},
    ) =>
        unseenNames({
            catalogue: cat,
            state: { ...at('first', done), ...over },
            ctx: {},
            level,
            isRevealed: () => false,
            unvisitedAreas: [],
        });

    it('keeps another story’s title back as a chapter ahead is, its steps done or not', () => {
        expect(kept(twoTitles('The prison'), 'found')).toEqual(['The prison']);
        expect(kept(twoTitles('The prison'), 'found', ['well', 'cell'])).toEqual(['The prison']);
        expect(kept(twoTitles('The prison'), 'left')).toEqual([]);
        expect(kept(twoTitles('The prison'), 'all')).toEqual([]);
    });

    it('keeps back one that only its steps’ stories leave out', () => {
        const cat: Catalogue = {
            ...base,
            walkthrough: {
                chapters: [
                    { id: 'mine', title: 'The harbour', steps: [step('well', { when: FIRST })] },
                    { id: 'theirs', title: 'The prison', steps: [step('cell', { when: SECOND })] },
                ],
            },
        };
        expect(kept(cat, 'found')).toEqual(['The prison']);
        /* the title screen: no story is read, so no title is safe to say */
        const title = { phase: 'title', variant: undefined } as const;
        expect(kept(cat, 'left', [], title)).toEqual(['The harbour', 'The prison']);
    });

    it.each(['The old harbour', 'the Old Harbour', 'Old harbour', ' The old harbour '])(
        'not when a chapter that is there and named says the same title: "%s"',
        title => {
            expect(kept(twoTitles(title, 'The old harbour'), 'found')).toEqual([]);
        },
    );

    it('keeps back a chapter left out while its story is unread, as a chapter ahead is', () => {
        const over = { variant: undefined };
        const unread = kept({ ...base, walkthrough }, 'found', ['gate'], over);
        expect(unread).toEqual(['The prison', 'The tower', 'The end']);
        expect(kept({ ...base, walkthrough }, 'left', ['gate'], over)).toEqual([]);
    });

    it('keeps the title of a later shared chapter back while the story is unread', () => {
        const said = kept({ ...base, walkthrough }, 'found', ['gate'], { variant: undefined });
        expect(said).toContain('The end');
        expect(said).not.toContain('The town');
    });

    it('a step’s title may name what its own story, or its chapter’s, tells', () => {
        const cat = (over: { chapter?: Condition; step?: Condition }): Catalogue => ({
            ...base,
            items: [{ id: 'key', label: 'Iron Key', revealWhen: FIRST }],
            walkthrough: {
                chapters: [
                    {
                        id: 'c',
                        title: 'The harbour',
                        when: over.chapter,
                        steps: [step('well', { title: 'Take the Iron Key', when: over.step })],
                    },
                ],
            },
        });
        expect(spoilerProblems(cat({})).length).toBe(1);
        expect(spoilerProblems(cat({ step: FIRST }))).toEqual([]);
        expect(spoilerProblems(cat({ chapter: FIRST }))).toEqual([]);
        expect(spoilerProblems(cat({ step: SECOND })).length).toBe(1);
    });
});

describe('MISSIONS-72: the pack check reads a chapter’s and a step’s when', () => {
    it('names the one that asks for something the pack doesn’t declare', () => {
        const cat: Catalogue = {
            ...base,
            walkthrough: {
                chapters: [
                    {
                        id: 'c',
                        title: 'C',
                        when: { has: 'bow' },
                        steps: [step('well', { when: { has: 'hook' } })],
                    },
                ],
            },
        };
        expect(checkCatalogue(cat)).toEqual([
            'walkthrough c.when: unknown item "bow"',
            'walkthrough c/well.when: unknown item "hook"',
        ]);
    });
});
