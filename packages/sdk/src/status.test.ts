import { describe, expect, it } from 'vitest';
import type { CatalogueMission } from './catalogue/missions-schema.js';
import type { Catalogue, CatalogueSlot } from './catalogue/catalogue-schema.js';
import {
    counterByRole,
    counterRowViews,
    createEvaluationContext,
    findItemCount,
    formatDuration,
    formatPlaytime,
    collectibleRowStatus,
    getCollectibleStatus,
    getCounterView,
    readCounterView,
    getMissionProgress,
    getMissionReach,
    getMissionStatus,
    getReferenceVisibility,
    isMissionAvailable,
    layoutCounterIds,
    objectiveStatuses,
    layoutSlotViews,
    variantShuffling,
} from './status.js';
import type { MissionReach, SlotView, VariantShuffling } from './status.js';
import type { ObjectiveMeta } from './registry-schema.js';
import type { GameState } from './types-schema.js';

const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'kokiri_forest',
    position: null,
    inventory: ['kokiri_emerald'],
    objectives: {},
    flags: {},
    counters: { skulltulas: 4, wallet_tier: 1 },
    flagSets: { gs: [0b01] },
};

const catalogue: Catalogue = {
    items: [
        { id: 'kokiri_emerald', label: 'E' },
        { id: 'goron_ruby', label: 'R' },
    ],
    counters: [
        { id: 'skulltulas', label: 'GS', max: 100 },
        { id: 'wallet_tier', label: 'Wallet', display: { '1': '200' } },
        { id: 'hearts', label: 'Hearts' },
    ],
    flagSets: ['gs'],
    inventoryLayouts: [],
    missions: [
        { id: 'emerald', title: 'Emerald', group: 'main', done: { has: 'kokiri_emerald' } },
        {
            id: 'ruby',
            title: 'Ruby',
            group: 'main',
            done: { has: 'goron_ruby' },
            availableWhen: { mission: 'emerald' },
        },
        { id: 'loop_a', title: 'A', group: 'side', done: { mission: 'loop_b' } },
        { id: 'loop_b', title: 'B', group: 'side', done: { mission: 'loop_a' } },
        {
            id: 'gs10',
            title: 'Wallet',
            group: 'side',
            done: { counter: 'skulltulas', gte: 10 },
            progress: { counter: 'skulltulas', target: 10 },
        },
    ],
    collectibles: [],
    reference: [],
    chips: [],
    pinRules: [],
};

function mission(id: string) {
    const m = catalogue.missions.find(x => x.id === id);
    if (!m) throw new Error(`fixture missing mission ${id}`);
    return m;
}

describe('missions', () => {
    const ctx = createEvaluationContext(catalogue, base);

    it('derives done / active', () => {
        expect(getMissionStatus(mission('emerald'), base, ctx)).toBe('done');
        expect(getMissionStatus(mission('ruby'), base, ctx)).toBe('active');
    });

    /* flags: d = done, f = failed; a flag left out is unknown */
    it.each([
        ['done when done is met, with no failed condition', { d: true }, false, 'done'],
        ['active when done is unmet, with no failed condition', { d: false }, false, 'active'],
        ['unknown when done is unknown, with no failed condition', {}, false, 'unknown'],
        ['done when done and failed are both met: done wins', { d: true, f: true }, true, 'done'],
        ['done when done is met and failed is unknown', { d: true }, true, 'done'],
        ['failed when failed is met and done is unmet', { d: false, f: true }, true, 'failed'],
        ['active when done and failed are both unmet', { d: false, f: false }, true, 'active'],
        ['unknown when done is unmet and failed is unknown', { d: false }, true, 'unknown'],
        ['unknown when failed is met but done is unknown', { f: true }, true, 'unknown'],
    ] as const)('reads %s', (_name, flags, hasFailed, expected) => {
        const m = {
            id: 'm',
            title: 'M',
            group: 'main' as const,
            done: { flag: 'd' },
            ...(hasFailed ? { failed: { flag: 'f' } } : {}),
        };
        const s = { ...base, flags };
        expect(getMissionStatus(m, s, createEvaluationContext(catalogue, s))).toBe(expected);
    });

    it('resolves availability through other missions', () => {
        expect(isMissionAvailable(mission('ruby'), base, ctx)).toBe(true);
        const fresh = { ...base, inventory: [] };
        expect(
            isMissionAvailable(mission('ruby'), fresh, createEvaluationContext(catalogue, fresh)),
        ).toBe(false);
    });

    /* flag w: an unmet when leaves the mission out, met or unknown keeps it (MISSIONS-41) */
    it.each([
        ['unmet', { w: false }, false],
        ['met', { w: true }, true],
        ['unknown', {}, true],
    ])('MISSIONS-41: a when that is %s', (_name, flags, shown) => {
        const m: CatalogueMission = {
            id: 'm',
            title: 'M',
            group: 'main',
            done: { flag: 'd' },
            when: { flag: 'w' },
        };
        const s = { ...base, flags };
        expect(isMissionAvailable(m, s, createEvaluationContext(catalogue, s))).toBe(shown);
    });

    it('MISSIONS-41: a met when is no sign the mission is reached', () => {
        const m: CatalogueMission = {
            id: 'm',
            title: 'M',
            group: 'main',
            done: { flag: 'd' },
            when: { flag: 'w' },
            steps: [{ id: 's', label: 'S', done: { flag: 's' } }],
        };
        const s = { ...base, flags: { d: false, w: true, s: false } };
        expect(getMissionReach(m, s, createEvaluationContext(catalogue, s))).toBe('ahead');
        const noSign: CatalogueMission = { ...m, steps: [] };
        expect(getMissionReach(noSign, s, createEvaluationContext(catalogue, s))).toBe('unknown');
    });

    it('treats a mission dependency cycle as unknown instead of recursing forever', () => {
        expect(getMissionStatus(mission('loop_a'), base, ctx)).toBe('unknown');
    });

    it('ITEMS-40: reports progress as the game holds it, past the target too', () => {
        expect(getMissionProgress(mission('gs10'), base)).toEqual({ current: 4, target: 10 });
        expect(
            getMissionProgress(mission('gs10'), { ...base, counters: { skulltulas: 53 } }),
        ).toEqual({ current: 53, target: 10 });
        expect(getMissionProgress(mission('emerald'), base)).toBeNull();
    });
});

/* MISSIONS-21: whether the player has reached a mission, for hiding the rest against spoilers.
 * Flags: d = done, f = failed, o = open, s = a step done; a flag left out is unknown. The player
 * is in kokiri_forest; the counter c is read only when given. A sign is one the save keeps:
 * the open rule, progress, a step (not the player's place). */
describe('mission reach', () => {
    type Extra = Partial<
        Pick<CatalogueMission, 'failed' | 'availableWhen' | 'location' | 'progress' | 'steps'>
    >;
    /* the save: its flags, and its counters where the row reads one */
    type Save = { flags: Record<string, boolean>; counters?: Record<string, number> };
    type Row = [string, Save, Extra, MissionReach];
    const step = { id: 's', label: 'S', done: { flag: 's' } };
    it.each<Row>([
        ['reached when done', { flags: { d: true } }, {}, 'reached'],
        [
            'reached when failed',
            { flags: { d: false, f: true } },
            { failed: { flag: 'f' } },
            'reached',
        ],
        ['unknown when its state is unread', { flags: {} }, {}, 'unknown'],
        /* review, 2026-12-12: a pack that declares no sign can't say it isn't reached */
        ['unknown when open with no sign declared', { flags: { d: false } }, {}, 'unknown'],
        [
            'reached when its open rule holds',
            { flags: { d: false, o: true } },
            { availableWhen: { flag: 'o' } },
            'reached',
        ],
        [
            'unknown when its open rule is unread',
            { flags: { d: false } },
            { availableWhen: { flag: 'o' } },
            'unknown',
        ],
        /* being at its place is no sign: it lasts only while there, so the quest would hide
         * again on leaving (review, 2026-12-12) */
        [
            'unknown when its place is its only sign, there or not',
            { flags: { d: false } },
            { location: 'kokiri_forest' },
            'unknown',
        ],
        [
            'ahead at its place when its lasting sign is unmet',
            { flags: { d: false, s: false } },
            { location: 'kokiri_forest', steps: [step] },
            'ahead',
        ],
        [
            'reached when its progress is above nought',
            { flags: { d: false }, counters: { c: 2 } },
            { progress: { counter: 'c', target: 5 } },
            'reached',
        ],
        [
            'ahead when its progress is nought',
            { flags: { d: false }, counters: { c: 0 } },
            { progress: { counter: 'c', target: 5 } },
            'ahead',
        ],
        [
            'unknown when its progress is unread',
            { flags: { d: false } },
            { progress: { counter: 'c', target: 5 } },
            'unknown',
        ],
        [
            'reached when a step is done',
            { flags: { d: false, s: true } },
            { steps: [step] },
            'reached',
        ],
        [
            'ahead when no step is done',
            { flags: { d: false, s: false } },
            { steps: [step] },
            'ahead',
        ],
        ['unknown when a step is unread', { flags: { d: false } }, { steps: [step] }, 'unknown'],
        [
            'reached when one sign holds and another is unread',
            { flags: { d: false, o: true } },
            { availableWhen: { flag: 'o' }, steps: [step] },
            'reached',
        ],
    ])('%s', (_name, save, extra, expected) => {
        const m: CatalogueMission = {
            id: 'm',
            title: 'M',
            group: 'main',
            done: { flag: 'd' },
            ...extra,
        };
        const s: GameState = { ...base, flags: save.flags, counters: save.counters ?? {} };
        expect(getMissionReach(m, s, createEvaluationContext(catalogue, s))).toBe(expected);
    });
});

describe('reference visibility', () => {
    const ctx = createEvaluationContext(catalogue, base);
    it.each([
        ['always shown without a condition', undefined, 'revealed'],
        ['revealed when met', { has: 'kokiri_emerald' }, 'revealed'],
        ['hidden when unmet', { has: 'goron_ruby' }, 'hidden'],
        ['unknown when the state is not streamed', { flag: 'learned' }, 'unknown'],
    ] as const)('%s', (_n, revealWhen, expected) => {
        expect(
            getReferenceVisibility(
                { id: 'e', title: 'E', ...(revealWhen ? { revealWhen } : {}) },
                base,
                ctx,
            ),
        ).toBe(expected);
    });
});

describe('collectibles', () => {
    it.each([
        ['collected', { bit: { set: 'gs', index: 0, mask: 1 } }, 'collected'],
        ['missing', { bit: { set: 'gs', index: 0, mask: 2 } }, 'missing'],
        [
            'untracked when the flag set is not streamed',
            { bit: { set: 'chest:85', index: 0, mask: 1 } },
            'untracked',
        ],
        ['untracked without a condition', undefined, 'untracked'],
    ] as const)('%s', (_n, collectedBy, expected) => {
        expect(
            getCollectibleStatus(
                { id: 'x', name: 'X', ...(collectedBy ? { collectedBy } : {}) },
                base,
            ),
        ).toBe(expected);
    });
});

describe('counters', () => {
    const counter = (id: string) => {
        const c = catalogue.counters.find(x => x.id === id);
        if (!c) throw new Error(`fixture missing counter ${id}`);
        return c;
    };
    it('formats value/max, mapped display, and unknown', () => {
        expect(getCounterView(counter('skulltulas'), base)?.text).toBe('4/100');
        expect(getCounterView(counter('wallet_tier'), base)?.text).toBe('200');
        expect(getCounterView(counter('hearts'), base)).toBeNull();
    });
});

describe('counter roles and formats', () => {
    const withRoles: Catalogue = {
        ...catalogue,
        counters: [
            { id: 'hp', label: 'Health', role: 'health', max: 200, format: 'percent' },
            { id: 'small_keys', label: 'Keys', role: 'keys' },
        ],
    };
    const state: GameState = { ...base, counters: { hp: 150, small_keys: 2 } };

    it('formats a percent counter against its max', () => {
        expect(counterByRole(withRoles, state, 'health')).toMatchObject({
            text: '75%',
            fraction: 0.75,
        });
    });

    it('reads a percent counter with no max as a 0..1 share', () => {
        const share: Catalogue['counters'][number] = {
            id: 'hp',
            label: 'Health',
            format: 'percent',
        };
        expect(getCounterView(share, { ...base, counters: { hp: 0.4 } })?.text).toBe('40%');
    });

    it('ITEMS-37: shows a percent with the digits its pack asks for', () => {
        const explored = (decimals?: number): Catalogue['counters'][number] => ({
            id: 'rooms',
            label: 'Castle explored',
            format: 'percent',
            max: 1000,
            ...(decimals === undefined ? {} : { decimals }),
        });
        const state = { ...base, counters: { rooms: 2006 } };
        expect(getCounterView(explored(1), state)?.text).toBe('200.6%');
        expect(getCounterView(explored(2), state)?.text).toBe('200.60%');
        expect(getCounterView(explored(), state)?.text).toBe('201%');
    });

    /* Unknown is not 0: a max that isn't streamed, or is 0, gives no share at all. */
    it('shows no percent when its max counter is unread or not positive', () => {
        const ofCap: Catalogue['counters'][number] = {
            id: 'mp',
            label: 'Magic',
            format: 'percent',
            max: 'mpCap',
        };
        expect(getCounterView(ofCap, { ...base, counters: { mp: 24 } })).toBeNull();
        expect(getCounterView(ofCap, { ...base, counters: { mp: 24, mpCap: 0 } })).toBeNull();
        expect(getCounterView(ofCap, { ...base, counters: { mp: 24, mpCap: 48 } })?.text).toBe(
            '50%',
        );
    });

    it('finds a counter by role, and nothing when none has it or the value is absent', () => {
        expect(counterByRole(withRoles, state, 'keys')?.text).toBe('2');
        expect(counterByRole(withRoles, state, 'magic')).toBeUndefined();
        expect(counterByRole(withRoles, base, 'health')).toBeUndefined();
    });
});

describe('variantShuffling', () => {
    const declared: Catalogue = {
        ...catalogue,
        variants: [
            { id: 'vanilla', label: 'Vanilla' },
            { id: 'randomizer', label: 'Randomizer', shuffled: true },
        ],
    };
    it.each([
        ['no variant in the state', undefined, declared, 'plain'],
        ['a declared plain variant', 'vanilla', declared, 'plain'],
        ['a declared shuffled variant', 'randomizer', declared, 'shuffled'],
        /* Unknown is neither: hints are withheld, objectives aren't marked undone. */
        ['a variant the pack does not declare', 'mystery', declared, 'unknown'],
        ['a variant before the catalogue has loaded', 'vanilla', undefined, 'unknown'],
    ] as const)('%s', (_name, variant, cat, expected) => {
        const state: GameState = variant === undefined ? base : { ...base, variant };
        expect(variantShuffling(state, cat)).toBe(expected);
    });
});

describe('durations', () => {
    it.each([
        [0, `0'00"000`],
        [999, `0'00"999`],
        [83_456, `1'23"456`],
        [600_000, `10'00"000`],
        /* ITEMS-40: a hacked clock below zero, as the game holds it */
        [-1000, `-0'01"000`],
        [-83_456, `-1'23"456`],
        /* ITEMS-78: an hour or more reads in hours */
        [3_599_999, `59'59"999`],
        [3_600_000, '1h 00m 00s'],
        [26_943_200, '7h 29m 03s'],
        [-7_200_000, '-2h 00m 00s'],
    ])('ITEMS-78: shows %i ms as %s', (ms, text) => {
        expect(formatDuration(ms)).toBe(text);
    });

    it.each([1.5, -0.5, Number.NaN, Number.POSITIVE_INFINITY])('refuses %d ms', ms => {
        expect(() => formatDuration(ms)).toThrow(/isn't a duration/);
    });

    it.each<[number, string]>([
        [511_983, '8m 31s'],
        [8_698_000, '2h 24m 58s'],
        [42_000, '42s'],
        [0, '0s'],
        [999, '0s'],
        [59_999, '59s'],
        [60_000, '1m 00s'],
        [3_599_999, '59m 59s'],
        [3_600_000, '1h 00m 00s'],
        [7_385_000, '2h 03m 05s'],
        [-42_000, '-42s'],
        [-8_698_000, '-2h 24m 58s'],
    ])('ITEMS-99: %d ms of time played reads %s, milliseconds left off', (ms, text) => {
        expect(formatPlaytime(ms)).toBe(text);
    });

    it('ITEMS-99: time played refuses what a duration refuses', () => {
        for (const ms of [1.5, Number.NaN, Number.POSITIVE_INFINITY])
            expect(() => formatPlaytime(ms)).toThrow(/isn't a duration/);
    });

    it('ITEMS-99: the same three values as a duration keep their milliseconds under an hour', () => {
        expect([511_983, 8_698_000, 42_000].map(formatDuration)).toEqual([
            `8'31"983`,
            '2h 24m 58s',
            `0'42"000`,
        ]);
    });

    it('ITEMS-99: a playtime counter shows as time played; a malformed one says so, as a duration does', () => {
        const played = { id: 'played', label: 'Play Time', format: 'playtime' as const };
        expect(getCounterView(played, { ...base, counters: { played: 511_983 } })).toEqual({
            value: 511_983,
            text: '8m 31s',
            max: null,
        });
        expect(readCounterView(played, { ...base, counters: { played: 16.5 } }).kind).toBe(
            'malformed',
        );
        expect(readCounterView(played, { ...base, counters: {} }).kind).toBe('unread');
    });

    it('formats a duration counter as a time, not a number', () => {
        const record = { id: 'record', label: 'Record', format: 'duration' as const };
        expect(getCounterView(record, { ...base, counters: { record: 83_456 } })).toEqual({
            value: 83_456,
            text: `1'23"456`,
            max: null,
        });
        expect(getCounterView(record, { ...base, counters: {} })).toBeNull();
        /* not whole milliseconds: no view, rather than throwing mid-render */
        expect(getCounterView(record, { ...base, counters: { record: 16.5 } })).toBeNull();
        /* ITEMS-40: a hacked clock below zero is the game's own value, shown signed */
        expect(getCounterView(record, { ...base, counters: { record: -1 } })).toEqual({
            value: -1,
            text: `-0'00"001`,
            max: null,
        });
    });

    /* review fix: an unshowable value read as "not tracked", as if the pack streamed nothing */
    it.each<[string, Catalogue['counters'][number], Record<string, number>, string]>([
        ['unread', { id: 'n', label: 'N' }, {}, 'unread'],
        ['read', { id: 'n', label: 'N' }, { n: 3 }, 'shown'],
        ['a duration in whole ms', { id: 'n', label: 'N', format: 'duration' }, { n: 16 }, 'shown'],
        [
            'a duration of 16.5 ms',
            { id: 'n', label: 'N', format: 'duration' },
            { n: 16.5 },
            'malformed',
        ],
        [
            'ITEMS-40: a duration of -1 ms (a hacked clock)',
            { id: 'n', label: 'N', format: 'duration' },
            { n: -1 },
            'shown',
        ],
        [
            'a percent whose max is unread',
            { id: 'n', label: 'N', format: 'percent', max: 'cap' },
            { n: 2 },
            'unread',
        ],
        [
            'a percent of a 0 max',
            { id: 'n', label: 'N', format: 'percent', max: 'cap' },
            { n: 0, cap: 0 },
            'unread',
        ],
        [
            'a percent of a negative max',
            { id: 'n', label: 'N', format: 'percent', max: 'cap' },
            { n: 2, cap: -4 },
            'malformed',
        ],
    ])('readCounterView: %s', (_name, counter, counters, kind) => {
        expect(readCounterView(counter, { ...base, counters }).kind).toBe(kind);
    });

    /* ITEMS-46: the player reads the fault under the counter's label; its id is for the hover */
    it('says why a counter is malformed: the fault alone for the player, after its id for the author', () => {
        const record = { id: 'record', label: 'Record', format: 'duration' as const };
        expect(readCounterView(record, { ...base, counters: { record: 16.5 } })).toEqual({
            kind: 'malformed',
            fault: "16.5 isn't whole milliseconds",
            reason: "record: 16.5 isn't whole milliseconds",
        });
        const share = { id: 'share', label: 'Share', format: 'percent' as const, max: 'cap' };
        expect(readCounterView(share, { ...base, counters: { share: 2, cap: -4 } })).toEqual({
            kind: 'malformed',
            fault: "a total of -4 can't give a percent",
            reason: "share: a total of -4 can't give a percent",
        });
    });
});

describe('counters layouts', () => {
    const layout = {
        kind: 'counters' as const,
        id: 'bottles',
        title: 'Bottles',
        counters: ['p1', 'p2', 'p3'],
    };
    const state = { ...base, counters: { p1: 4, p3: 0 } };

    it('shows every counter, read or not, by default', () => {
        expect(layoutCounterIds(layout, state)).toEqual(['p1', 'p2', 'p3']);
    });

    it('leaves out the counters the state lacks when asked, keeping a zero', () => {
        expect(layoutCounterIds({ ...layout, hideMissing: true }, state)).toEqual(['p1', 'p3']);
        expect(
            layoutCounterIds({ ...layout, hideMissing: true }, { ...base, counters: {} }),
        ).toEqual([]);
    });
});

describe('item counts', () => {
    const potion = { id: 'potion', label: 'Potion', count: 'potions' };
    it.each([
        ['counted and read', potion, { potions: 3 }, 3],
        ['counted, holding none', potion, { potions: 0 }, 0],
        ['counted but not read', potion, {}, undefined],
        ['not counted', { id: 'sword', label: 'Sword' }, { potions: 3 }, undefined],
    ])('%s', (_, item, counters, expected) => {
        expect(findItemCount(item, { ...base, counters })).toBe(expected);
    });
});

describe('counter row', () => {
    const row: Catalogue = {
        ...catalogue,
        counters: [
            ...catalogue.counters,
            { id: 'keys', label: 'Keys', icon: 'key' },
            { id: 'coins', label: 'Coins' },
        ],
        counterRow: [
            { kind: 'count', counter: 'keys', label: 'Key' },
            {
                kind: 'held',
                id: 'big_key',
                label: 'Big Key',
                icon: 'big_key',
                held: { flag: 'big' },
            },
            { kind: 'count', counter: 'coins' },
        ],
    };
    const cells = (counters: Record<string, number>, flags: Record<string, boolean>) =>
        counterRowViews(row, { ...base, counters, flags }).map(c => [
            c.label,
            c.value,
            c.muted,
            c.icon,
            c.counter,
        ]);

    it.each<[string, Record<string, number>, Record<string, boolean>, unknown[]]>([
        [
            'counts two digits, muted at zero; held says Yes',
            { keys: 0, coins: 7 },
            { big: true },
            [
                ['Key', '00', true, 'key', 'keys'],
                ['Big Key', 'Yes', false, 'big_key', undefined],
                ['Coins', '07', false, undefined, 'coins'],
            ],
        ],
        [
            'not held: a muted No, never a dash; a count past two digits stays whole',
            { keys: 3, coins: 150 },
            { big: false },
            [
                ['Key', '03', false, 'key', 'keys'],
                ['Big Key', 'No', true, 'big_key', undefined],
                ['Coins', '150', false, undefined, 'coins'],
            ],
        ],
        /* unknown is not false: a cell the state can't fill is left out, never "—" or "00" */
        ['nothing read: an empty row', {}, {}, []],
        ['only the coins read', { coins: 2 }, {}, [['Coins', '02', false, undefined, 'coins']]],
    ])('%s', (_name, counters, flags, expected) => {
        expect(cells(counters, flags)).toEqual(expected);
    });

    it('is empty for a pack that declares none', () => {
        expect(counterRowViews(catalogue, base)).toEqual([]);
    });

    it('ITEMS-38: draws a percent or a time as its card does, not as a raw count', () => {
        const formatted: Catalogue = {
            ...catalogue,
            counters: [
                { id: 'map', label: 'Map', format: 'percent', max: 1000, decimals: 1 },
                { id: 'magic', label: 'Magic', format: 'percent', max: 'magicMax' },
                { id: 'magicMax', label: 'Magic max' },
                { id: 'best', label: 'Best', format: 'duration' },
                { id: 'coins', label: 'Coins', format: 'number', max: 'magicMax' },
                { id: 'broken', label: 'Broken', format: 'percent', max: -5 },
            ],
            counterRow: [
                { kind: 'count', counter: 'map' },
                { kind: 'count', counter: 'magic' },
                { kind: 'count', counter: 'best' },
                { kind: 'count', counter: 'coins' },
                { kind: 'count', counter: 'broken' },
            ],
        };
        const row = (counters: Record<string, number>) =>
            counterRowViews(formatted, { ...base, counters }).map(c => [c.label, c.value, c.muted]);
        expect(row({ map: 2006, magic: 24, magicMax: 48, best: 83_456 })).toEqual([
            ['Map', '200.6%', false],
            ['Magic', '50%', false],
            ['Best', '1\'23"456', false],
        ]);
        expect(row({ map: 0 })).toEqual([['Map', '0.0%', true]]);
        /* a percent whose maximum isn't read is left out, as an unread count is */
        expect(row({ magic: 24 })).toEqual([]);
        /* a value its format can't show is the pack's fault, said as Items says it */
        expect(row({ best: 1.5 })).toEqual([['Best', 'Pack error', false]]);
        /* a plain number stays a two-digit count, its max or not */
        expect(row({ coins: 3, magicMax: 48 })).toEqual([['Coins', '03', false]]);
        /* a maximum of 0 is a real state (no meter yet): left out, not 0% */
        expect(row({ magic: 24, magicMax: 0 })).toEqual([]);
        /* a negative maximum is the pack's fault, never greyed as an empty count */
        expect(row({ broken: 0 })).toEqual([['Broken', 'Pack error', false]]);
    });

    it("ITEMS-39: a Pack error carries the reason, as Items' card does; nothing else does", () => {
        const formatted: Catalogue = {
            ...catalogue,
            counters: [
                { id: 'best', label: 'Best', format: 'duration' },
                { id: 'keys', label: 'Keys' },
            ],
            counterRow: [
                { kind: 'count', counter: 'best' },
                { kind: 'count', counter: 'keys' },
            ],
        };
        const problems = (counters: Record<string, number>) =>
            counterRowViews(formatted, { ...base, counters }).map(c => c.packError);
        expect(problems({ best: 1.5, keys: 0 })).toEqual([
            { fault: "1.5 isn't whole milliseconds", reason: "best: 1.5 isn't whole milliseconds" },
            undefined,
        ]);
        expect(problems({ best: 1500 })).toEqual([undefined]);
    });

    it('throws on a counter the catalogue lacks (checkCatalogue refuses it first)', () => {
        const broken: Catalogue = {
            ...catalogue,
            counterRow: [{ kind: 'count', counter: 'nope' }],
        };
        expect(() => counterRowViews(broken, { ...base, counters: { nope: 1 } })).toThrow(
            /unknown counter "nope"/,
        );
        /* even while the state hasn't read it: the mistake is the pack's, not the moment's */
        expect(() => counterRowViews(broken, { ...base, counters: {} })).toThrow(
            /unknown counter "nope"/,
        );
    });
});

describe('objectiveStatuses', () => {
    const emerald: ObjectiveMeta = {
        id: 'emerald',
        label: 'Get the emerald',
        completedByItems: ['kokiri_emerald'],
    };
    const talk: ObjectiveMeta = { id: 'talk', label: 'Talk' };
    const objectives = new Map([
        [emerald.id, emerald],
        [talk.id, talk],
    ]);

    it.each<[string, GameState, VariantShuffling, Record<string, string>]>([
        ['plain: the item decides', base, 'plain', { emerald: 'complete' }],
        ['plain, not held', { ...base, inventory: [] }, 'plain', { emerald: 'incomplete' }],
        /* shuffled, a held item proves nothing either way: neither done nor not done */
        ['shuffled: items never count', base, 'shuffled', { emerald: 'unknown' }],
        [
            'shuffled, not held: still unknown',
            { ...base, inventory: [] },
            'shuffled',
            { emerald: 'unknown' },
        ],
        [
            'shuffled, but the game reports it',
            { ...base, objectives: { emerald: 'incomplete' } },
            'shuffled',
            { emerald: 'incomplete' },
        ],
        /* not knowing whether items are shuffled, a held item proves nothing */
        ['shuffling unknown: unknown', base, 'unknown', { emerald: 'unknown' }],
        [
            'shuffling unknown, but the game says complete',
            { ...base, objectives: { emerald: 'complete' } },
            'unknown',
            { emerald: 'complete' },
        ],
        [
            'what the game reports passes through',
            { ...base, objectives: { talk: 'incomplete' } },
            'plain',
            { talk: 'incomplete', emerald: 'complete' },
        ],
    ])('%s', (_name, state, shuffling, expected) => {
        expect(objectiveStatuses(objectives, state, shuffling)).toEqual(expected);
    });
});

describe('objectiveStatuses by flags', () => {
    const exit: ObjectiveMeta = { id: 'exit', label: 'Exit', completedByFlags: ['e1m1.finished'] };
    const byCondition: ObjectiveMeta = { id: 'by', label: 'By', completedBy: { flag: 'k' } };
    const objectives = new Map([
        [exit.id, exit],
        [byCondition.id, byCondition],
    ]);
    it('MISSIONS-25: an objective whose flags are not streamed is unknown, not incomplete', () => {
        expect(objectiveStatuses(objectives, { ...base, flags: {} }, 'plain')).toEqual({
            exit: 'unknown',
            by: 'unknown',
        });
    });
    it('MISSIONS-25: flags streamed decide it, as a condition does', () => {
        const state = { ...base, flags: { 'e1m1.finished': true, k: false } };
        expect(objectiveStatuses(objectives, state, 'plain')).toEqual({
            exit: 'complete',
            by: 'incomplete',
        });
    });
});

describe('layoutSlotViews', () => {
    const grid = (slots: CatalogueSlot[]) =>
        ({ kind: 'slotGrid', id: 'g', title: 'G', columns: 3, slots }) as const;
    const views = (slots: CatalogueSlot[], state: GameState = base) =>
        layoutSlotViews(grid(slots), state, createEvaluationContext(catalogue, state));
    const { inventory: _read, ...inventoryUnread } = base;

    it.each<[string, CatalogueSlot, SlotView[]]>([
        [
            'a plain slot is always drawn, held',
            'kokiri_emerald',
            [{ id: 'kokiri_emerald', applies: 'yes', status: 'collected', held: 'met' }],
        ],
        [
            'a plain slot is always drawn, not held',
            'goron_ruby',
            [{ id: 'goron_ruby', applies: 'yes', status: 'missing', held: 'unmet' }],
        ],
        [
            'a slot whose when is met is drawn',
            { id: 'goron_ruby', when: { at: 'kokiri_forest' } },
            [{ id: 'goron_ruby', applies: 'yes', status: 'missing', held: 'unmet' }],
        ],
        [
            'a slot whose when is unmet is left out',
            { id: 'goron_ruby', when: { at: 'death_mountain' } },
            [],
        ],
        [
            'a slot whose when is unknown is drawn, applies unknown, not tracked',
            { id: 'kokiri_emerald', when: { flag: 'unread' } },
            [{ id: 'kokiri_emerald', applies: 'unknown', status: 'untracked', held: 'unknown' }],
        ],
    ])('%s', (_name, slot, expected) => {
        expect(views([slot])).toEqual(expected);
    });

    it.each<[string, GameState, string, SlotView['status']]>([
        [
            'an unread inventory: a plain slot is not tracked',
            inventoryUnread,
            'kokiri_emerald',
            'untracked',
        ],
        [
            'ITEMS-25: an item the decoder does not read is not tracked, not missing',
            { ...base, inventoryUnread: ['goron_ruby'] },
            'goron_ruby',
            'untracked',
        ],
    ])('%s', (_name, state, slot, status) => {
        expect(views([slot], state)).toEqual([
            { id: slot, applies: 'yes', status, held: 'unknown' },
        ]);
    });

    it('keeps the order of the slots it draws', () => {
        expect(
            views([
                'kokiri_emerald',
                { id: 'goron_ruby', when: { at: 'death_mountain' } },
                { id: 'zora_sapphire', when: { at: 'kokiri_forest' } },
            ]).map(v => v.id),
        ).toEqual(['kokiri_emerald', 'zora_sapphire']);
    });
});

/* ITEMS-23: an upgrade chain is one slot, the stage held */
describe('layoutSlotViews: a chain', () => {
    const chain: CatalogueSlot = { chain: ['picto', 'deluxe', 'golden'] };
    const at = (inventory: string[] | undefined, inventoryUnread?: string[]): GameState => {
        const { inventory: _base, ...rest } = base;
        return {
            ...rest,
            ...(inventory ? { inventory } : {}),
            ...(inventoryUnread ? { inventoryUnread } : {}),
        };
    };
    const view = (state: GameState) =>
        layoutSlotViews(
            { kind: 'slotGrid', id: 'g', title: 'G', columns: 3, slots: [chain] },
            state,
            createEvaluationContext(catalogue, state),
        );

    it.each<[string, GameState, string, SlotView['status'], SlotView['held']]>([
        ['ITEMS-23: none held: the first stage, missing', at([]), 'picto', 'missing', 'unmet'],
        ['ITEMS-23: the first held: it, held', at(['picto']), 'picto', 'collected', 'met'],
        [
            'ITEMS-23: a middle stage held: it',
            at(['picto', 'deluxe']),
            'deluxe',
            'collected',
            'met',
        ],
        [
            'ITEMS-23: the latest held wins, whatever else is',
            at(['golden', 'picto']),
            'golden',
            'collected',
            'met',
        ],
        ['ITEMS-23: a later stage held alone: it', at(['deluxe']), 'deluxe', 'collected', 'met'],
        [
            'ITEMS-24: the inventory unread: the first stage, not tracked',
            at(undefined),
            'picto',
            'untracked',
            'unknown',
        ],
        [
            'ITEMS-24: none held and a stage unread: the first stage, not tracked',
            at([], ['golden']),
            'picto',
            'untracked',
            'unknown',
        ],
        [
            'ITEMS-24: a held stage may stand for a later one unread: it, not tracked, but held',
            at(['picto'], ['golden']),
            'picto',
            'untracked',
            'met',
        ],
        [
            'ITEMS-24: an unread stage before the one held decides nothing',
            at(['golden'], ['deluxe']),
            'golden',
            'collected',
            'met',
        ],
        [
            'ITEMS-24: an unread stage before the latest held, a later one read and not held',
            at(['deluxe'], ['picto']),
            'deluxe',
            'collected',
            'met',
        ],
    ])('%s', (...row) => {
        const [, state, id, status, held] = row;
        expect(view(state)).toEqual([{ id, applies: 'yes', status, held }]);
    });

    it('ITEMS-23: a chain of one is that item', () => {
        const one = (state: GameState) =>
            layoutSlotViews(
                {
                    kind: 'slotGrid',
                    id: 'g',
                    title: 'G',
                    columns: 3,
                    slots: [{ chain: ['picto'] }],
                },
                state,
                createEvaluationContext(catalogue, state),
            );
        expect(one(at(['picto']))).toEqual([
            { id: 'picto', applies: 'yes', status: 'collected', held: 'met' },
        ]);
        expect(one(at([]))).toEqual([
            { id: 'picto', applies: 'yes', status: 'missing', held: 'unmet' },
        ]);
    });
});

describe('collectibleRowStatus (ITEMS-43)', () => {
    const flags = { open: true, shut: false, got: true, lost: false };
    const st: GameState = { ...base, flags };
    it.each([
        ['no when: its own status', undefined, { flag: 'got' }, 'collected'],
        ['when met, not collected', { flag: 'open' }, { flag: 'lost' }, 'missing'],
        ['when met, collected', { flag: 'open' }, { flag: 'got' }, 'collected'],
        ['when met, collection unread', { flag: 'open' }, { flag: 'unread' }, 'untracked'],
        ['when unmet: not in the list', { flag: 'shut' }, { flag: 'got' }, null],
        [
            'when unknown: not tracked, never missing',
            { flag: 'unread' },
            { flag: 'lost' },
            'untracked',
        ],
    ] as const)('%s', (_, when, collectedBy, expected) => {
        const entry = { id: 'e', name: 'E', collectedBy, ...(when ? { when } : {}) };
        expect(collectibleRowStatus(entry, st)).toBe(expected);
    });
});
