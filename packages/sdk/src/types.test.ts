import { describe, expect, expectTypeOf, it } from 'vitest';
import { findInventoryContradiction, playReachedAfter } from './types.js';
import {
    GameStateSchema,
    OptionalStateFieldSchema,
    type GamePhase,
    type GameState,
    type OptionalStateField,
} from './types-schema.js';

type OptionalKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? K : never }[keyof T];

describe("playReachedAfter: a run is the player's once it reaches play (SHELL-28)", () => {
    const rows: [before: boolean, phase: GamePhase, after: boolean][] = [
        [false, 'in_stage', true],
        [true, 'in_stage', true],
        /* boot screens, an intro movie, the file select: before play, still before */
        [false, 'loading', false],
        [false, 'menu', false],
        [false, 'cutscene', false],
        [false, 'paused', false],
        /* a loading screen between stages, the pause menu, a scene in play: still play */
        [true, 'loading', true],
        [true, 'menu', true],
        [true, 'cutscene', true],
        [true, 'paused', true],
        /* the title is never play, and ends it */
        [false, 'title', false],
        [true, 'title', false],
    ];
    it.each(rows)('reached %s, then %s: %s', (before, phase, after) => {
        expect(playReachedAfter(before, phase)).toBe(after);
    });
});

describe('OptionalStateFieldSchema', () => {
    it("lists exactly GameState's optional fields", () => {
        const optional = Object.entries(GameStateSchema.shape)
            .filter(([, field]) => field.isOptional())
            .map(([key]) => key);
        expect([...OptionalStateFieldSchema.options].sort()).toEqual(optional.sort());
        expectTypeOf<OptionalStateField>().toEqualTypeOf<OptionalKeys<GameState>>();
    });
});

describe('findInventoryContradiction', () => {
    const base: GameState = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'here',
        position: null,
        objectives: {},
        flags: {},
    };
    it.each<[string, Partial<GameState>, string | undefined]>([
        ['no unread list', { inventory: ['bow'] }, undefined],
        ['no inventory read', { inventoryUnread: ['bow'] }, undefined],
        ['apart', { inventory: ['bow'], inventoryUnread: ['light_arrows'] }, undefined],
        [
            'an item in both',
            { inventory: ['bow', 'shield'], inventoryUnread: ['light_arrows', 'shield'] },
            'inventoryUnread: "shield" is also in inventory',
        ],
    ])('%s', (_name, over, expected) => {
        expect(findInventoryContradiction({ ...base, ...over })).toBe(expected);
    });
});
