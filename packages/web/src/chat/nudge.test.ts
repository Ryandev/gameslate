import type { SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import type { ReplyAction } from '../ai/llm.js';
import {
    collectiblePinOnMap,
    pickNudgeTarget,
    routeWaypoints,
    seedTurnsWithNudge,
    withNudgeWaypoint,
} from './nudge.js';
import { cellMap, oneLayerMap, pin, pos, state } from '../testing/fixtures.js';
import { categoryShownForCase, PIN_CATEGORY_CASES } from '../testing/pinCategoryCases.js';
import { scopeAt } from '../testing/spoilers.js';

const progress = (s = state()) => ({
    state: s,
    manualDone: new Set<string>(),
    pinRules: [],
    shuffled: false,
    categoryShown: () => true,
    spoilers: EVERYTHING_SCOPE,
});
const obj = (id: string) => ({ id, label: id });

describe('pickNudgeTarget', () => {
    const map = oneLayerMap([
        pin('door', { requiresObjective: 'open_door' }),
        pin('key', { requiresObjective: 'get_key' }),
        pin('loose_goal', { kind: 'objective' }),
    ]);

    it('points at the first incomplete objective that has a pin here', () => {
        expect(pickNudgeTarget(map, [obj('get_key'), obj('open_door')], progress())?.lm.id).toBe(
            'key',
        );
        const keyDone = state({ objectives: { get_key: 'complete' } });
        expect(
            pickNudgeTarget(map, [obj('get_key'), obj('open_door')], progress(keyDone))?.lm.id,
        ).toBe('door');
    });

    /* fail-loud: an objective only its item completes, with the inventory unread, may be done */
    const byKey = { id: 'get_key', label: 'get_key', completedByItems: ['key_item'] };
    const { inventory: _read, ...unread } = state();
    it.each<[string, ReturnType<typeof progress>, string | undefined]>([
        ['inventory read, item not held: its pin', progress(state({ inventory: [] })), 'key'],
        ['inventory unread: skipped for the next one', progress(unread), 'door'],
    ])('an objective done by items, %s', (_name, p, expected) => {
        expect(pickNudgeTarget(map, [byKey, obj('open_door')], p)?.lm.id).toBe(expected);
    });

    it('never falls back to an objective pin whose objective may be done', () => {
        const goal = pin('goal', { kind: 'objective', requiresObjective: 'get_key' });
        expect(pickNudgeTarget(oneLayerMap([goal]), [byKey], progress(unread))).toBeNull();
    });

    it('falls back to any unfinished objective pin, and skips hand-marked ones', () => {
        expect(pickNudgeTarget(map, [], progress())).toEqual({
            lm: pin('loose_goal', { kind: 'objective' }),
            layerId: 'f1',
        });
        const marked = { ...progress(), manualDone: new Set(['temple:loose_goal']) };
        expect(pickNudgeTarget(map, [], marked)).toBeNull();
    });
});

describe('SPOILERS-15: a nudge never points at a pin the map keeps back', () => {
    const goal = pin('boss_door', { kind: 'objective', revealWhen: { flag: 'seen' } });
    const here = state({ flags: { seen: false } });
    const at = (level: SpoilerLevel, reveals: string[] = []) =>
        pickNudgeTarget(oneLayerMap([goal]), [], {
            ...progress(here),
            spoilers: scopeAt(level, { state: here, reveals }),
        })?.lm.id;
    it.each<[string, SpoilerLevel, string[], string | undefined]>([
        ['level 2, kept back', 'left', [], undefined],
        ['level 1, kept back', 'found', [], undefined],
        ['level 2, revealed', 'left', [`pin:${here.locationId}/boss_door`], 'boss_door'],
        ['level 3', 'all', [], 'boss_door'],
    ])('%s', (_name, level, reveals, expected) => {
        expect(at(level, reveals)).toBe(expected);
    });
});

describe('MAP-99: a nudge never points at a pin in a cell the level leaves out', () => {
    const goal = pin('vault', { kind: 'objective', cell: 'b' });
    const here = state({ flags: { b: false } });
    const at = (level: SpoilerLevel) =>
        pickNudgeTarget(cellMap([goal], ['b']), [], {
            ...progress(here),
            spoilers: scopeAt(level, { state: here }),
        })?.lm.id;
    it.each<[SpoilerLevel, string | undefined]>([
        ['found', undefined],
        ['left', 'vault'],
        ['all', 'vault'],
    ])('level %s', (level, expected) => {
        expect(at(level)).toBe(expected);
    });
});

describe('pickNudgeTarget reads a kind-less pin as the map draws it', () => {
    /* Regression: a kind-less ref_ pin was not calibration here, so a nudge could point at it */
    it('never points at a ref_ calibration pin, even one tied to an objective', () => {
        const map = oneLayerMap([pin('ref_door', { requiresObjective: 'open_door' })]);
        expect(pickNudgeTarget(map, [obj('open_door')], progress())).toBeNull();
    });
});

describe('pickNudgeTarget skips pins from a category the player does not show', () => {
    it.each(PIN_CATEGORY_CASES)('$name: offered $offered', c => {
        const goal = pin('goal', { kind: 'objective', ...c.category });
        const target = pickNudgeTarget(oneLayerMap([goal]), [], {
            ...progress(),
            categoryShown: categoryShownForCase(c),
            spoilers: EVERYTHING_SCOPE,
        });
        expect(target?.lm.id === 'goal').toBe(c.offered);
    });
});

describe('pickNudgeTarget skips the pin of an active objective in a category the player does not show', () => {
    it.each(PIN_CATEGORY_CASES)('$name: offered $offered', c => {
        const goal = pin('goal', { requiresObjective: 'o1', ...c.category });
        const target = pickNudgeTarget(oneLayerMap([goal]), [obj('o1')], {
            ...progress(),
            categoryShown: categoryShownForCase(c),
            spoilers: EVERYTHING_SCOPE,
        });
        expect(target?.lm.id === 'goal').toBe(c.offered);
    });
});

describe('nudge actions', () => {
    const target = { lm: pin('key', { requiresObjective: 'get_key' }), layerId: 'f1' };
    const ask: ReplyAction = { kind: 'followup', id: 'a', label: 'More?', prompt: 'more' };

    it('leads with a waypoint to the highlighted pin unless the AI offered one', () => {
        const merged = withNudgeWaypoint([ask], target);
        expect(merged.map(a => a.id)).toEqual(['wp-key', 'a']);
        expect(withNudgeWaypoint(merged, target).filter(a => a.kind === 'waypoint')).toHaveLength(
            1,
        );
        expect(withNudgeWaypoint([ask], null)).toEqual([ask]);
    });

    it('shows at most six actions', () => {
        expect(
            withNudgeWaypoint(
                Array.from({ length: 8 }, () => ask),
                target,
            ),
        ).toHaveLength(6);
    });
});

describe('routeWaypoints', () => {
    it('starts at the player when their position is known', () => {
        const to = { landmarkId: 'k', world: [1, 2, 3] as [number, number, number], label: 'Key' };
        expect(routeWaypoints(pos(4, 5, 6), to)).toEqual([
            { world: [4, 5, 6], label: 'Start' },
            to,
        ]);
        expect(routeWaypoints(null, to)).toEqual([to]);
    });
});

describe('seedTurnsWithNudge', () => {
    const nudge = {
        title: 'Nudge',
        text: ' Try the east door. ',
        loading: false,
        tier: 1 as const,
    };

    it('CHAT-10: adds the finished nudge as a question in the core words and its answer', () => {
        const turns = seedTurnsWithNudge([], nudge);
        expect(turns.map(t => [t.role, t.content])).toEqual([
            ['user', 'What should I focus on next from here?'],
            ['assistant', 'Try the east door.'],
        ]);
        /* CHAT-10: the core's own question goes as written */
        expect(turns[0]?.asked).toBe('typed');
    });

    it("doesn't repeat it, or add one still loading", () => {
        const once = seedTurnsWithNudge([], nudge);
        expect(seedTurnsWithNudge(once, nudge)).toBe(once);
        expect(seedTurnsWithNudge([], { ...nudge, loading: true })).toEqual([]);
        expect(seedTurnsWithNudge([], null)).toEqual([]);
    });
});

describe('collectiblePinOnMap', () => {
    it('finds the pin for a collectible only on its own map', () => {
        const collectedBy = { bit: { set: 'gs', index: 0, mask: 4 } };
        const map = oneLayerMap([pin('gs1', { collectedBy })]);
        const entry = { id: 'gs1', name: 'GS', locationId: 'temple', collectedBy };
        expect(collectiblePinOnMap(map, 'temple', entry)?.lm.id).toBe('gs1');
        expect(collectiblePinOnMap(map, 'field', entry)).toBeNull();
        expect(collectiblePinOnMap(undefined, 'temple', entry)).toBeNull();
    });
});
