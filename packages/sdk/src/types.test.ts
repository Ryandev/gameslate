import { describe, expect, expectTypeOf, it } from 'vitest';
import {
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
