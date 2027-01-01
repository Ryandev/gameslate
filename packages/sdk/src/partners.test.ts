import { describe, expect, it } from 'vitest';
import { MAX_PLAYER_NUMBER } from './types.js';
import { GameStateSchema, type GameState } from './types-schema.js';

const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'water_temple',
    position: null,
    objectives: {},
    flags: {},
};
const parse = (partners: unknown) => GameStateSchema.safeParse({ ...base, partners });

describe('GameState partners', () => {
    it('COOP-01: a partner is a number from P2 up, where they are and their position', () => {
        const r = parse([
            {
                player: 2,
                locationId: 'water_temple',
                position: { x: 1, y: 2, z: 3, headingDeg: 90 },
            },
            { player: 3, locationId: 'kakariko_village' },
            { player: 4 },
        ]);
        expect(r.success).toBe(true);
        expect(r.data?.partners?.map(p => p.player)).toEqual([2, 3, 4]);
    });

    it.each<[string, unknown]>([
        ['P1, the local player', [{ player: 1 }]],
        ['a number past the last', [{ player: MAX_PLAYER_NUMBER + 1 }]],
        ['not a whole number', [{ player: 2.5 }]],
        ['two partners with one number', [{ player: 2 }, { player: 2 }]],
        ['a position with no place', [{ player: 2, position: { x: 0, y: 0, z: 0 } }]],
        [
            'a position off the number line',
            [{ player: 2, locationId: 'a', position: { x: Infinity, y: 0, z: 0 } }],
        ],
        ['a place id past the bound', [{ player: 2, locationId: 'x'.repeat(201) }]],
    ])('COOP-01: refuses %s', (_name, partners) => {
        expect(parse(partners).success).toBe(false);
    });

    it('COOP-02: drops whatever else a plugin puts on a partner (a name, a team, a room)', () => {
        const r = parse([
            {
                player: 2,
                locationId: 'water_temple',
                name: 'Saria',
                teamId: 'default',
                roomId: 'secret-room',
                host: 'anchor.example',
                clientId: 1234,
            },
        ]);
        expect(r.success).toBe(true);
        expect(r.data?.partners).toEqual([{ player: 2, locationId: 'water_temple' }]);
        expect(JSON.stringify(r.data)).not.toMatch(/Saria|secret-room|anchor\.example|1234/);
    });
});
