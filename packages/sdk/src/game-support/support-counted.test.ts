import { describe, expect, it } from 'vitest';
import type { GamePack } from '../pack/pack.js';
import { SAMPLE_PACK } from './testing/sample-game.js';
import type { ReferenceEntry } from '../guide-schema.js';
import {
    compareWithCount,
    countedMarks,
    FAILING_IDS,
    markForShare,
    type CountedMarks,
    type CountInput,
} from './support-counted.js';
import { APP_GIVES_IDS } from './support-features.js';
import type { Features } from './support-features-schema.js';

type Cat = GamePack['catalogue'];

/* a pack with one thing changed: the sample's catalogue, overridden */
const packWith = (over: Partial<Cat>, describeState = true): CountInput['pack'] => ({
    catalogue: { ...SAMPLE_PACK.catalogue, ...over },
    ...(describeState ? { describeState: () => [] } : {}),
});
const count = (over: Partial<Cat>, extra: Partial<CountInput> = {}): CountedMarks =>
    countedMarks({ pack: packWith(over), capabilities: [], ...extra });

const item = (id: string, over: Record<string, unknown> = {}) => ({ id, label: id, ...over });
const many = <T>(n: number, make: (i: number) => T): T[] =>
    Array.from({ length: n }, (_, i) => make(i));

describe('markForShare', () => {
    it.each([
        [8, 10, 'yes'],
        [7, 10, 'partial'],
        [80, 100, 'yes'],
        [79, 100, 'partial'],
        [1, 10, 'partial'],
        [10, 100, 'partial'],
        [9, 100, 'no'],
        [0, 10, 'no'],
        [0, 0, 'no'],
        [3, 0, 'no'],
    ] as const)('SUPPORT-38: %i of %i is %s', (found, total, mark) => {
        expect(markForShare(found, total)).toBe(mark);
    });
});

describe('missions.collectibles counts a list that can be opened (ITEMS-104)', () => {
    const list = (id: string, counter?: string) => ({
        id,
        title: id,
        noun: id,
        entries: [{ id: 'a', name: 'A' }],
        ...(counter ? { counter } : {}),
    });
    const drawnCounter = { id: 'n', label: 'N' };
    const layout = { kind: 'counters' as const, id: 'p', title: 'P', counters: ['n'] };

    it('ITEMS-104: a game whose only list nobody can open counts none, and one that opens counts', () => {
        const unreachable = count({
            collectibles: [list('shards')],
            counters: [drawnCounter],
            inventoryLayouts: [layout],
        });
        expect(unreachable['missions.collectibles']).toBe('no');
        const reachable = count({
            collectibles: [list('shards', 'n')],
            counters: [drawnCounter],
            inventoryLayouts: [layout],
        });
        expect(reachable['missions.collectibles']).toBe('yes');
    });
});

describe('countedMarks: what a pack alone settles', () => {
    it('SUPPORT-38: reads the pack only, giving the six ids compared today', () => {
        const marks = countedMarks({
            pack: SAMPLE_PACK,
            capabilities: [],
            hasTimelines: false,
        });
        expect(marks['items.carried']).toBe('yes');
        expect(marks['missions.main']).toBe('yes');
        expect(marks['missions.side']).toBe('no');
        expect(marks['missions.collectibles']).toBe('no');
        expect(marks['missions.timeline']).toBe('no');
        expect(marks['chat.suggestions']).toBe('yes');
    });

    it('SUPPORT-38: timelines are left out when the pack cannot be asked', () => {
        expect(countedMarks({ pack: SAMPLE_PACK, capabilities: [] })).not.toHaveProperty(
            'missions.timeline',
        );
        expect(
            countedMarks({ pack: SAMPLE_PACK, capabilities: [], hasTimelines: true })[
                'missions.timeline'
            ],
        ).toBe('yes');
    });

    it.each([
        [0, 'no'],
        [1, 'partial'],
        [2, 'partial'],
        [3, 'yes'],
    ] as const)('SUPPORT-38: %i suggested questions is %s', (n, mark) => {
        const chips = many(n, i => ({ id: `c${i}`, label: 'L', prompt: `Where is part ${i}?` }));
        expect(count({ chips })['chat.suggestions']).toBe(mark);
    });

    it('SUPPORT-39: main missions are yes, a walkthrough alone stands in as partial, neither is no', () => {
        const walkthrough = {
            chapters: [{ id: 'c', title: 'C', steps: [{ id: 's', title: 'S', text: 'T' }] }],
        };
        expect(count({ missions: [] })['missions.main']).toBe('no');
        expect(count({ missions: [], walkthrough })['missions.main']).toBe('partial');
        expect(count({})['missions.main']).toBe('yes');
        /* a source that only says objectives is a half at most: no mission to read in the panel */
        expect(count({ missions: [] }, { capabilities: ['objectives'] })['missions.main']).toBe(
            'partial',
        );
    });

    it('SUPPORT-38: carried is something listed, or a source that says inventory', () => {
        expect(count({ items: [] })['items.carried']).toBe('no');
        expect(count({ items: [] }, { capabilities: ['inventory'] })['items.carried']).toBe('yes');
    });

    it.each([
        [8, 'yes'],
        [7, 'partial'],
        [1, 'partial'],
        [0, 'no'],
    ] as const)('SUPPORT-38: %i of 10 items with a picture is %s', (withIcon, mark) => {
        const items = many(10, i => item(`i${i}`, i < withIcon ? { icon: 'x' } : {}));
        expect(count({ items })['items.gamePictures']).toBe(mark);
    });

    it('SUPPORT-38: the details, the place and the map of an item come from its guide entry', () => {
        const items = many(10, i => item(`i${i}`));
        const itemGuide = many(10, i => ({
            id: `g${i}`,
            title: 'G',
            item: `i${i}`,
            ...(i < 8 ? { summary: 'what it does and when to use it' } : {}),
            ...(i < 5 ? { where: 'in the cellar' } : {}),
            ...(i < 4 ? { pinId: 'p' } : {}),
        }));
        const marks = count({ items, itemGuide });
        expect(marks['items.details']).toBe('yes');
        expect(marks['items.whereToFind']).toBe('partial');
        /* of the five that say where they are, four open it on the map */
        expect(marks['items.showOnMap']).toBe('yes');
    });

    it('SUPPORT-38: level is both counters, one, or none', () => {
        const levelProgress = { toNext: 'xp', level: 'lv' };
        expect(count({ levelProgress })['items.level']).toBe('yes');
        expect(count({ levelProgress: { toNext: 'xp' } })['items.level']).toBe('partial');
        expect(count({})['items.level']).toBe('no');
    });

    it('SUPPORT-38: counts are the counters a layout or the row shows', () => {
        const counters = many(10, i => ({ id: `k${i}`, label: 'K' }));
        const shown = (n: number) => [
            {
                kind: 'counters' as const,
                id: 'l',
                title: 'T',
                counters: many(n, i => `k${i}`),
            },
        ];
        expect(count({ counters, inventoryLayouts: shown(8) })['items.counts']).toBe('yes');
        expect(count({ counters, inventoryLayouts: shown(1) })['items.counts']).toBe('partial');
        expect(count({ counters, inventoryLayouts: [] })['items.counts']).toBe('no');
        expect(
            count({
                counters,
                inventoryLayouts: [],
                counterRow: many(9, i => ({ kind: 'count' as const, counter: `k${i}` })),
            })['items.counts'],
        ).toBe('yes');
    });

    it('SUPPORT-38: the walkthrough is the steps the game ticks, and a pin marks where next', () => {
        const step = (i: number) => ({
            id: `s${i}`,
            title: 'S',
            text: 'T',
            ...(i < 8 ? { done: { flag: 'f' } } : {}),
            ...(i < 1 ? { pinId: 'p' } : {}),
        });
        const walkthrough = { chapters: [{ id: 'c', title: 'C', steps: many(10, step) }] };
        const marks = count({ walkthrough });
        expect(marks['missions.walkthrough']).toBe('yes');
        expect(marks['map.nextMarked']).toBe('partial');
        expect(count({})['missions.walkthrough']).toBe('no');
        expect(count({})['map.nextMarked']).toBe('no');
    });

    it('SUPPORT-38: a mission or a step that opens its place counts for Show on map', () => {
        const missions = many(5, i => ({
            id: `m${i}`,
            title: 'M',
            group: 'main' as const,
            done: { flag: 'f' },
            ...(i < 4 ? { pins: [{ pinId: 'p', locationId: 'l' }] } : {}),
        }));
        expect(count({ missions })['missions.showOnMap']).toBe('yes');
        expect(count({ missions: missions.slice(4) })['missions.showOnMap']).toBe('no');
    });

    it('SUPPORT-38: the manual pages give the Manual ids', () => {
        const section = (id: string, entries: ReferenceEntry[]) => ({
            id,
            title: id,
            entries,
        });
        const entry = (id: string, over: Partial<ReferenceEntry> = {}) => ({
            id,
            title: id,
            ...over,
        });
        const row = (buttons?: string[]) => ({
            label: 'L',
            detail: 'D',
            ...(buttons ? { buttons } : {}),
        });
        const catalogue: Partial<Cat> = {
            reference: [
                section('controls', [
                    entry('c', {
                        pad: 'xbox',
                        rows: [row(['A']), row(['B']), row(['X']), row(['Y']), row()],
                    }),
                ]),
                section('moves', [
                    entry('m1', { sequence: ['A'] }),
                    entry('m2', { sequence: ['B'] }),
                    entry('m3'),
                ]),
                section('cast', [
                    entry('p1', { icon: 'p1', revealWhen: { flag: 'f' } }),
                    entry('p2', { icon: 'p2' }),
                ]),
                section('lore', [entry('l1')]),
                section('sofar', [entry('s1', { when: { flag: 'f' } })]),
            ],
            manual: {
                sections: [
                    { id: 'a', title: 'Controls', kind: 'controls', ref: 'controls' },
                    { id: 'b', title: 'Moves', kind: 'moves', ref: 'moves' },
                    { id: 'c', title: 'Cast', kind: 'people', ref: 'cast' },
                    { id: 'd', title: 'Story', kind: 'story', ref: 'lore', soFar: 'sofar' },
                    {
                        id: 'e',
                        title: 'Screen',
                        kind: 'onScreen',
                        picture: 'pic',
                        callouts: [{ label: 'HP', text: 'Your health' }],
                    },
                ],
            },
        };
        const marks = count(catalogue);
        expect(marks['ref.controllerPicture']).toBe('yes');
        expect(marks['ref.moveButtons']).toBe('partial');
        expect(marks['ref.people']).toBe('yes');
        expect(marks['ref.backstory']).toBe('yes');
        expect(marks['ref.storySoFar']).toBe('yes');
        expect(marks['ref.onScreen']).toBe('yes');
        /* one of two people, the one so-far entry (the lore never waits, so it is not counted): 2 of 3 */
        expect(marks['ref.fillsInAsYouPlay']).toBe('partial');
        const bare = count({});
        for (const id of ['ref.controllerPicture', 'ref.onScreen', 'ref.enemyFilters']) {
            expect(bare[id]).toBe('no');
        }
        /* with no manual the page kinds are unknown: these are left out, not counted as none */
        for (const id of [
            'ref.moveButtons',
            'ref.people',
            'ref.backstory',
            'ref.storySoFar',
            'ref.fillsInAsYouPlay',
        ]) {
            expect(bare).not.toHaveProperty(id);
        }
    });

    it('SUPPORT-38: a controls page with no pad draws no picture', () => {
        const reference = [
            {
                id: 'controls',
                title: 'C',
                entries: [
                    { id: 'c', title: 'C', rows: [{ label: 'L', detail: 'D', buttons: ['A'] }] },
                ],
            },
        ];
        const manual = (pad?: 'xbox') => ({
            sections: [
                {
                    id: 'a',
                    title: 'Controls',
                    kind: 'controls' as const,
                    ref: 'controls',
                    ...(pad ? { pad } : {}),
                },
            ],
        });
        expect(count({ reference, manual: manual() })['ref.controllerPicture']).toBe('no');
        expect(count({ reference, manual: manual('xbox') })['ref.controllerPicture']).toBe('yes');
    });

    it('SUPPORT-38: a filter on the enemy list or a Reference section is a filter', () => {
        const filters = [{ id: 'k', label: 'Kind', choices: [{ id: 'a', label: 'A' }] }];
        expect(
            count({ actorNotes: { file: 'f', reference: { id: 'r', title: 'R', filters } } })[
                'ref.enemyFilters'
            ],
        ).toBe('yes');
    });

    it('SUPPORT-38: knows your game needs the state facts, then item, counter and walkthrough', () => {
        const walkthrough = {
            chapters: [{ id: 'c', title: 'C', steps: [{ id: 's', title: 'S', text: 'T' }] }],
        };
        const whole = { ...SAMPLE_PACK.catalogue, walkthrough };
        const input = (cat: Cat, describeState = true): CountInput => ({
            pack: { catalogue: cat, ...(describeState ? { describeState: () => [] } : {}) },
            capabilities: [],
        });
        expect(countedMarks(input(whole))['chat.knowsYourGame']).toBe('yes');
        expect(countedMarks(input(SAMPLE_PACK.catalogue))['chat.knowsYourGame']).toBe('partial');
        expect(countedMarks(input(whole, false))['chat.knowsYourGame']).toBe('no');
    });

    it('SUPPORT-41: the app marks its own ids yes in every game', () => {
        expect([...APP_GIVES_IDS].sort()).toEqual(['map.follow', 'map.notes']);
        expect(count({})).not.toHaveProperty('map.rotate');
        const marks = count({});
        for (const id of APP_GIVES_IDS) expect(marks[id]).toBe('yes');
    });

    it('SUPPORT-40: leaves out what needs a built map, a total or a look', () => {
        const marks = count({});
        for (const id of ['map.render', 'map.routes', 'map.floors', 'chat.hints', 'ref.enemies']) {
            expect(marks).not.toHaveProperty(id);
        }
    });
});

describe('compareWithCount', () => {
    const features = (state: 'yes' | 'partial' | 'no' | 'na', ids: string[]): Features =>
        Object.fromEntries(ids.map(id => [id, { state }]));

    it('SUPPORT-39: a yes where the pack shows only a partial fails, naming the id', () => {
        const { problems } = compareWithCount(features('yes', ['chat.suggestions']), {
            'chat.suggestions': 'partial',
        });
        expect(problems).toEqual(['chat.suggestions is "yes" but the pack shows only "partial"']);
    });

    it('SUPPORT-39: a partial where the pack shows partial or more passes', () => {
        const { problems, notes } = compareWithCount(features('partial', ['missions.main']), {
            'missions.main': 'partial',
        });
        expect(problems).toEqual([]);
        expect(notes).toEqual([]);
    });

    it("SUPPORT-39: a claim over nothing is the code check's, said once, not here", () => {
        const { problems, notes } = compareWithCount(features('yes', ['chat.suggestions']), {
            'chat.suggestions': 'no',
        });
        expect(problems).toEqual([]);
        expect(notes).toEqual([]);
    });

    it('SUPPORT-39: the ids compared today are the six', () => {
        expect(FAILING_IDS).toEqual([
            'items.carried',
            'missions.main',
            'missions.side',
            'missions.collectibles',
            'missions.timeline',
            'chat.suggestions',
        ]);
    });

    it('SUPPORT-40: any other id that claims more is a note, never a problem', () => {
        const { problems, notes } = compareWithCount(features('yes', ['items.details']), {
            'items.details': 'partial',
        });
        expect(problems).toEqual([]);
        expect(notes).toEqual(['items.details is "yes" but the pack shows "partial"']);
    });

    it('SUPPORT-40: a share counted that is more than the record says is a note', () => {
        const { problems, notes } = compareWithCount(features('no', ['items.details']), {
            'items.details': 'yes',
        });
        expect(problems).toEqual([]);
        expect(notes).toEqual([
            'items.details is "no" but the pack shows "yes": it can be marked more',
        ]);
    });

    it('SUPPORT-40: a mark that only says something is there is not told it could be more', () => {
        const { notes } = compareWithCount(features('partial', ['ref.people']), {
            'ref.people': 'yes',
        });
        expect(notes).toEqual([]);
    });

    it('SUPPORT-40: a na is not compared', () => {
        const out = compareWithCount(features('na', ['items.details', 'chat.suggestions']), {
            'items.details': 'yes',
            'chat.suggestions': 'no',
        });
        expect(out).toEqual({ problems: [], notes: [] });
    });

    it('SUPPORT-41: an app id marked no is a note', () => {
        const { problems, notes } = compareWithCount(features('no', ['map.follow']), {
            'map.follow': 'yes',
        });
        expect(problems).toEqual([]);
        expect(notes).toEqual([
            'map.follow is "no" but the pack shows "yes": it can be marked more',
        ]);
    });

    it("SUPPORT-41: map.rotate is not the app's: a file that says no is not noted", () => {
        expect(compareWithCount(features('no', ['map.rotate']), count({}))).toEqual({
            problems: [],
            notes: [],
        });
    });
});
