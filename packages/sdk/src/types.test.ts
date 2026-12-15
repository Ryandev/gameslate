import { describe, expect, expectTypeOf, it } from 'vitest';
import {
    findInventoryContradiction,
    GameStateSchema,
    OptionalStateFieldSchema,
    type GameState,
    type OptionalStateField,
} from './types.js';

type OptionalKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? K : never }[keyof T];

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
