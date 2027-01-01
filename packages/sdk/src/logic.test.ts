import { describe, expect, it } from 'vitest';
import {
    filterHintGraph,
    getActiveObjectivesForDifficulty,
    getObjectiveStatus,
    hintAgeFlags,
    isDifficultyUnknown,
    objectivesById,
    selectMapLayer,
} from './logic.js';
import type { GameManifest, HintGraph, HintNode, ObjectiveMeta } from './registry-schema.js';
import type { GameState } from './types-schema.js';

const held: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'cave',
    position: null,
    inventory: ['lamp'],
    objectives: {},
    flags: {},
};
const { inventory: _held, ...unread } = held;

function hint(id: string, over: Partial<HintNode> = {}): HintNode {
    return {
        id,
        locationIds: ['cave'],
        requires: {},
        excludes: {},
        reveals: [],
        isPlotSpoiler: false,
        tiers: { '1': 'look up', '2': 'climb' },
        ...over,
    };
}

const graph: HintGraph = {
    schemaVersion: 1,
    gameId: 'g',
    hints: [
        hint('plain'),
        hint('needs_lamp', { requires: { inventory: ['lamp'] } }),
        hint('until_rope', { excludes: { inventory: ['rope'] } }),
    ],
};

const hintIds = (state: GameState) =>
    filterHintGraph(graph, state, 2, { shuffled: false, objectives: new Map() }).map(h => h.id);

describe('filterHintGraph and the inventory', () => {
    it.each<[string, GameState, string[]]>([
        [
            'read: requirements and exclusions hold on what is held',
            held,
            ['plain', 'needs_lamp', 'until_rope'],
        ],
        /* an unread inventory proves no item held, nor any item missing */
        ['not read: only hints that ask nothing of it', unread, ['plain']],
        /* nor does an item the decoder doesn't read (sdk 0.5.12) */
        [
            'the lamp and rope not read: only hints that ask nothing of them',
            { ...held, inventory: [], inventoryUnread: ['lamp', 'rope'] },
            ['plain'],
        ],
    ])('%s', (_name, state, expected) => {
        expect(hintIds(state)).toEqual(expected);
    });
});

describe('CHAT-32: a hint with a when', () => {
    const story = { counter: 'chapter', gte: 3 };
    const choose = (hints: HintNode[], state: GameState) =>
        filterHintGraph({ schemaVersion: 1, gameId: 'g', hints }, state, 2, {
            shuffled: false,
            objectives: new Map(),
        }).map(h => h.id);

    it.each<[string, GameState, string[]]>([
        ['met: shown', { ...held, counters: { chapter: 3 } }, ['late']],
        ['unmet: left out', { ...held, counters: { chapter: 2 } }, []],
        ['unknown (the counter is not streamed): left out', held, []],
    ])('%s', (_name, state, expected) => {
        expect(choose([hint('late', { requires: { when: story } })], state)).toEqual(expected);
    });

    it('is read with the other requirements, and with the exclusions', () => {
        const state = { ...held, counters: { chapter: 3 } };
        expect(choose([hint('a', { requires: { when: story, flags: ['x'] } })], state)).toEqual([]);
        expect(
            choose(
                [hint('b', { requires: { when: story }, excludes: { inventory: ['lamp'] } })],
                state,
            ),
        ).toEqual([]);
    });
});

describe('CHAT-33: a hint with no places', () => {
    const state = { ...held, counters: { chapter: 3 } };
    const choose = (hints: HintNode[]) =>
        filterHintGraph({ schemaVersion: 1, gameId: 'g', hints }, state, 2, {
            shuffled: false,
            objectives: new Map(),
        }).map(h => h.id);

    it('shows anywhere when it has a when', () => {
        const anywhere = hint('anywhere', {
            locationIds: [],
            requires: { when: { counter: 'chapter', gte: 3 } },
        });
        expect(choose([anywhere])).toEqual(['anywhere']);
        expect(
            filterHintGraph(
                { schemaVersion: 1, gameId: 'g', hints: [anywhere] },
                { ...state, locationId: 'far_away' },
                2,
                { shuffled: false, objectives: new Map() },
            ).map(h => h.id),
        ).toEqual(['anywhere']);
    });

    it('shows nowhere without one', () => {
        expect(choose([hint('nowhere', { locationIds: [] })])).toEqual([]);
    });

    it('with places listed, still shows only there', () => {
        const there = hint('there', { requires: { when: { counter: 'chapter', gte: 3 } } });
        expect(
            filterHintGraph(
                { schemaVersion: 1, gameId: 'g', hints: [there] },
                { ...state, locationId: 'far_away' },
                2,
                { shuffled: false, objectives: new Map() },
            ),
        ).toEqual([]);
    });
});

describe('getObjectiveStatus by items', () => {
    const obj = {
        id: 'light',
        label: 'Light the cave',
        completedByItems: ['lamp'],
        completedByFlags: ['lit'],
    };
    it.each<[string, GameState, string, boolean?]>([
        ['held', held, 'complete'],
        ['not held', { ...held, inventory: [] }, 'incomplete'],
        ['inventory not read: unknown, not incomplete', unread, 'unknown'],
        [
            'its item not read: unknown, not incomplete',
            { ...held, inventory: [], inventoryUnread: ['lamp'] },
            'unknown',
        ],
        ['not read, but its flags complete it', { ...unread, flags: { lit: true } }, 'complete'],
        /* where items may be shuffled they prove nothing either way */
        ['not read, in a shuffled run items never count', unread, 'unknown', true],
        ['held, in a shuffled run', held, 'unknown', true],
        ['not held, in a shuffled run', { ...held, inventory: [] }, 'unknown', true],
        [
            'in a shuffled run, what the game reports',
            { ...held, objectives: { light: 'incomplete' } },
            'incomplete',
            true,
        ],
        [
            'not read, but the game says complete',
            { ...unread, objectives: { light: 'complete' } },
            'complete',
        ],
    ])('%s', (_name, state, expected, shuffled = false) => {
        expect(getObjectiveStatus(obj, state, shuffled)).toBe(expected);
    });

    it('an objective nothing but the game decides is incomplete unless reported, shuffled or not', () => {
        const talk = { id: 'talk', label: 'Talk' };
        expect(getObjectiveStatus(talk, held, true)).toBe('incomplete');
        expect(getObjectiveStatus({ ...talk, completedByItems: [] }, held, true)).toBe(
            'incomplete',
        );
    });
});

describe('getObjectiveStatus by flags and conditions', () => {
    const exit: ObjectiveMeta = {
        id: 'exit',
        label: 'Reach the exit',
        completedByFlags: ['e1m1.finished', 'e1m1.secret'],
    };
    const at = (flags: Record<string, boolean>, over: Partial<GameState> = {}): GameState => ({
        ...held,
        inventory: undefined,
        flags,
        ...over,
    });

    it.each<[string, GameState, string]>([
        ['MISSIONS-25: none of its flags streamed reads unknown', at({}), 'unknown'],
        [
            'MISSIONS-25: other maps flags only reads unknown',
            at({ 'e2m1.finished': true }),
            'unknown',
        ],
        [
            'MISSIONS-25: one flag unset and the other absent is incomplete',
            at({ 'e1m1.finished': false }),
            'incomplete',
        ],
        [
            'MISSIONS-25: one flag set, the other absent reads unknown',
            at({ 'e1m1.finished': true }),
            'unknown',
        ],
        [
            'MISSIONS-25: every flag set is complete',
            at({ 'e1m1.finished': true, 'e1m1.secret': true }),
            'complete',
        ],
        [
            'MISSIONS-25: every flag streamed and one unset is incomplete',
            at({ 'e1m1.finished': true, 'e1m1.secret': false }),
            'incomplete',
        ],
        [
            'MISSIONS-25: the game saying complete wins over absent flags',
            at({}, { objectives: { exit: 'complete' } }),
            'complete',
        ],
        [
            'MISSIONS-25: the game saying failed wins over absent flags',
            at({}, { objectives: { exit: 'failed' } }),
            'failed',
        ],
    ])('%s', (_name, state, expected) => {
        expect(getObjectiveStatus(exit, state, false)).toBe(expected);
    });

    it('MISSIONS-25: what the game reports stands while the flags are not streamed', () => {
        expect(
            getObjectiveStatus(exit, at({}, { objectives: { exit: 'incomplete' } }), false),
        ).toBe('incomplete');
    });

    it('MISSIONS-25: an objective with items as well is still decided by its items', () => {
        const both = { ...exit, completedByItems: ['lamp'] };
        expect(getObjectiveStatus(both, { ...held, inventory: [] }, false)).toBe('incomplete');
        expect(getObjectiveStatus(both, held, false)).toBe('complete');
        expect(
            getObjectiveStatus(
                both,
                { ...held, inventory: [], flags: { 'e1m1.finished': true, 'e1m1.secret': true } },
                false,
            ),
        ).toBe('complete');
    });

    describe('MISSIONS-27: completedBy', () => {
        const by = (completedBy: ObjectiveMeta['completedBy']): ObjectiveMeta => ({
            id: 'c',
            label: 'C',
            completedBy,
        });
        const state = (over: Partial<GameState>): GameState => ({ ...held, ...over });
        it('is complete when its condition is met, incomplete when unmet', () => {
            const rule = by({ any: [{ flag: 'a' }, { counter: 'kills', gte: 3 }] });
            expect(getObjectiveStatus(rule, state({ flags: { a: true } }), false)).toBe('complete');
            expect(
                getObjectiveStatus(
                    rule,
                    state({ flags: { a: false }, counters: { kills: 3 } }),
                    false,
                ),
            ).toBe('complete');
            expect(
                getObjectiveStatus(
                    rule,
                    state({ flags: { a: false }, counters: { kills: 2 } }),
                    false,
                ),
            ).toBe('incomplete');
        });
        it('is unknown when the state cannot say', () => {
            expect(getObjectiveStatus(by({ flag: 'a' }), state({}), false)).toBe('unknown');
            expect(getObjectiveStatus(by({ counter: 'kills', gte: 1 }), state({}), false)).toBe(
                'unknown',
            );
            expect(
                getObjectiveStatus(by({ has: 'lamp' }), { ...held, inventory: undefined }, false),
            ).toBe('unknown');
        });
        it('is one of the rules that complete it', () => {
            const rule = { ...by({ flag: 'a' }), completedByItems: ['lamp'] };
            expect(
                getObjectiveStatus(rule, state({ flags: { a: true }, inventory: [] }), false),
            ).toBe('complete');
            expect(getObjectiveStatus(rule, state({ flags: { a: false } }), false)).toBe(
                'complete',
            );
        });
        it('proves nothing in a shuffled run, and what the game reports stands', () => {
            expect(getObjectiveStatus(by({ flag: 'a' }), state({ flags: { a: true } }), true)).toBe(
                'unknown',
            );
            expect(
                getObjectiveStatus(
                    by({ flag: 'a' }),
                    state({ flags: { a: true }, objectives: { c: 'incomplete' } }),
                    true,
                ),
            ).toBe('incomplete');
        });
        it('reads a condition of several flags, whatever the place', () => {
            const rule = by({ all: [{ flag: 'a' }, { not: { flag: 'b' } }] });
            expect(getObjectiveStatus(rule, state({ flags: { a: true, b: false } }), false)).toBe(
                'complete',
            );
            expect(getObjectiveStatus(rule, state({ flags: { a: true, b: true } }), false)).toBe(
                'incomplete',
            );
            expect(getObjectiveStatus(rule, state({ flags: { a: true } }), false)).toBe('unknown');
        });
    });
});

/* Hints gated on an objective that a held item completes: the sdk decides it from the item, as
 * the Missions panel does, so a decoder needn't report it. */
describe('filterHintGraph and item-completed objectives', () => {
    const light: ObjectiveMeta = { id: 'light', label: 'Light it', completedByItems: ['lamp'] };
    const objectives = new Map([[light.id, light]]);
    const gated: HintGraph = {
        ...graph,
        hints: [
            hint('until_lit', { requires: { objectivesIncomplete: ['light'] } }),
            hint('once_lit', { requires: { objectivesComplete: ['light'] } }),
            hint('not_after_lit', { excludes: { objectivesComplete: ['light'] } }),
        ],
    };
    const ids = (state: GameState, objs: ReadonlyMap<string, ObjectiveMeta> = objectives) =>
        filterHintGraph(gated, state, 2, { shuffled: false, objectives: objs }).map(h => h.id);

    it.each<[string, GameState, string[]]>([
        ['its item held: complete', held, ['once_lit']],
        [
            'its item not held: incomplete',
            { ...held, inventory: [] },
            ['until_lit', 'not_after_lit'],
        ],
        /* unknown is neither: no hint that needs it done, or not done, or that it might spoil */
        ['the inventory unread: neither', unread, []],
        [
            'the game says complete',
            { ...held, inventory: [], objectives: { light: 'complete' } },
            ['once_lit'],
        ],
    ])('%s', (_name, state, expected) => {
        expect(ids(state)).toEqual(expected);
    });

    it('an objective the given manifest lacks is what the game reports, else unknown', () => {
        expect(ids(held, new Map())).toEqual([]);
        expect(ids({ ...held, objectives: { light: 'complete' } }, new Map())).toEqual([
            'once_lit',
        ]);
        expect(ids({ ...held, objectives: { light: 'incomplete' } }, new Map())).toEqual([
            'until_lit',
            'not_after_lit',
        ]);
    });

    /* the call shape before objectives were passed (mabelguide-timesplitters2's hints test) */
    it('without objectives, reads only what the state says', () => {
        const old = (state: GameState) =>
            filterHintGraph(gated, state, 2, { shuffled: false }).map(h => h.id);
        expect(old(held)).toEqual(['until_lit', 'not_after_lit']);
        expect(old({ ...held, objectives: { light: 'complete' } })).toEqual(['once_lit']);
    });
});

describe('objectivesById', () => {
    const manifest = (
        cave: ObjectiveMeta[],
        hill: ObjectiveMeta[],
    ): Pick<GameManifest, 'locations'> => ({
        locations: {
            cave: { name: 'Cave', objectives: cave },
            hill: { name: 'Hill', objectives: hill },
            town: { name: 'Town' },
        },
    });
    const lamp: ObjectiveMeta = { id: 'light', label: 'Light it', completedByItems: ['lamp'] };

    it("gathers every location's objectives; a shared id is one objective", () => {
        const byId = objectivesById(
            manifest(
                [lamp],
                [
                    { ...lamp, label: 'Light the hill' },
                    { id: 'climb', label: 'Climb' },
                ],
            ),
        );
        expect([...byId.keys()]).toEqual(['light', 'climb']);
        expect(byId.get('light')?.completedByItems).toEqual(['lamp']);
    });

    /* the manifest schema refuses a disagreement, so nothing throws while rendering */
    it('takes the first of a shared id that two locations complete differently', () => {
        const byId = objectivesById(manifest([lamp], [{ ...lamp, completedByItems: ['torch'] }]));
        expect(byId.get('light')?.completedByItems).toEqual(['lamp']);
    });
});

describe('hintAgeFlags', () => {
    it("names the two flags a hint's age reads", () => {
        expect(hintAgeFlags('adult')).toEqual(['age_adult', 'is_adult']);
    });
});

describe('isDifficultyUnknown', () => {
    const bare: GameManifest = {
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 2,
        title: 'G',
        capabilities: [],
        locations: {},
        items: {},
    };
    const listed: GameManifest = { ...bare, difficulties: { easy: { label: 'Easy', rank: 0 } } };
    const unlisted = bare;
    it.each<[string, GameManifest, string | undefined, boolean]>([
        ['MISSIONS-24: none read from a game that lists some', listed, undefined, true],
        ['MISSIONS-24: one the game does not list', listed, 'difficulty_7', true],
        ['a listed one', listed, 'easy', false],
        ['none read from a game that lists none', unlisted, undefined, false],
        ['a built-in one in a game that lists none', unlisted, 'hard', false],
    ])('%s', (_name, manifest, difficulty, expected) => {
        expect(isDifficultyUnknown(manifest, difficulty)).toBe(expected);
    });
});

describe('getActiveObjectivesForDifficulty', () => {
    const obj = (id: string, over: Partial<ObjectiveMeta> = {}): ObjectiveMeta => ({
        id,
        label: id,
        ...over,
    });
    const manifest: GameManifest = {
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 2,
        title: 'G',
        capabilities: [],
        difficulties: {
            agent: { label: 'Agent', rank: 0 },
            special_agent: { label: 'Special Agent', rank: 1 },
        },
        locations: {
            cave: {
                name: 'Cave',
                objectives: [
                    obj('always'),
                    obj('agent_up', { minDifficulty: 'agent' }),
                    obj('special_up', { minDifficulty: 'special_agent' }),
                    obj('agent_only', { difficulties: ['agent'] }),
                ],
            },
        },
        items: {},
    };
    const ids = (difficulty?: string) =>
        getActiveObjectivesForDifficulty(manifest, 'cave', difficulty).map(o => o.id);

    it('MISSIONS-24: a listed difficulty takes the objectives at or below its rank', () => {
        expect(ids('agent')).toEqual(['always', 'agent_up', 'agent_only']);
        expect(ids('special_agent')).toEqual(['always', 'agent_up', 'special_up']);
    });

    it('MISSIONS-24: a difficulty the game does not list is unknown: only objectives that need none are active', () => {
        expect(ids('difficulty_7')).toEqual(['always']);
    });

    it('MISSIONS-24: no difficulty read yet, from a game that lists some, is unknown too', () => {
        expect(ids(undefined)).toEqual(['always']);
    });

    it('MISSIONS-24: a game that lists no difficulties is unchanged without one', () => {
        const { difficulties: _listed, ...unlisted } = manifest;
        expect(
            getActiveObjectivesForDifficulty(unlisted, 'cave', undefined).map(o => o.id),
        ).toEqual(['always', 'agent_up', 'agent_only']);
    });

    it('MISSIONS-24: an unlisted difficulty an objective names outright still matches it', () => {
        const named: GameManifest = {
            ...manifest,
            locations: {
                cave: {
                    name: 'Cave',
                    objectives: [obj('seven', { difficulties: ['difficulty_7'] })],
                },
            },
        };
        expect(getActiveObjectivesForDifficulty(named, 'cave', 'difficulty_7')).toHaveLength(1);
    });
});

describe('selectMapLayer hold', () => {
    const floor = (id: string, priority: number, yRange: [number, number]) => ({
        id,
        name: id,
        priority,
        rooms: [],
        svg: 'x.svg',
        affine: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number],
        headingOffsetDeg: 0,
        headingSign: 1 as const,
        landmarks: [],
        yRange,
    });
    const map = {
        viewBox: [10, 10] as [number, number],
        hysteresisMs: 500,
        layers: [floor('low', 0, [-10, 0]), floor('high', 1, [1, 10])],
    };
    const high = { x: 0, y: 5, z: 0, headingDeg: 0 };

    it.each([
        ['MAP-595: a floor this map lacks is not held', 'elsewhere', 100, 'high'],
        ['MAP-595: a floor of this map is held within the hysteresis', 'low', 100, 'low'],
        ['MAP-596: a held floor is chosen again once the hysteresis passed', 'low', 600, 'high'],
    ])('%s', (_name, previousId, nowMs, expected) => {
        const out = selectMapLayer(map, high, { layerId: previousId, switchedAtMs: 0 }, nowMs);
        expect(out.layerId).toBe(expected);
    });
});
