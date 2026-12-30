import type { GameState } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { bridgeStateNeedsEnrich, enrichBridgeState } from './enrich-bridge-state.js';

const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'socket', asOf: 0 },
    locationId: 'clock_town',
    position: null,
    inventory: [],
    equipped: null,
    objectives: {},
    flags: { wrapper: true },
    enemies: [],
    npcs: [],
};
const MM = { counters: ['clockMinutes'], flagSets: ['owls'] };

describe('bridge state enrichment', () => {
    it('leaves a complete wrapper state alone', () => {
        const s = { ...base, counters: { clockMinutes: 1 }, flagSets: { owls: [2, 0] } };
        expect(bridgeStateNeedsEnrich(s, MM).any).toBe(false);
        expect(bridgeStateNeedsEnrich(base, {}).any).toBe(false);
    });

    it.each([
        ['a counter', { ...base, counters: { hearts: 3 }, flagSets: { owls: [1, 0] } }],
        ['a flag set', { ...base, counters: { hearts: 3, clockMinutes: 1 } }],
    ])('needs the direct read when the wrapper omits a listed %s', (_what, s) => {
        expect(bridgeStateNeedsEnrich(s, MM)).toEqual({ any: true, listed: true });
    });

    it('fills the listed counters, flag sets and flags from the direct read; wrapper wins elsewhere', () => {
        const s = { ...base, counters: { hearts: 3 } };
        const fresh = {
            ...base,
            counters: { hearts: 9, clockMinutes: 360 },
            flagSets: { owls: [5, 0], gs: [1] },
            flags: { wrapper: false, direct: true },
        };
        const out = enrichBridgeState(s, fresh, MM);
        expect(out.counters).toEqual({ hearts: 3, clockMinutes: 360 });
        expect(out.flagSets).toEqual({ owls: [5, 0], gs: [1] });
        expect(out.flags).toEqual({ wrapper: true, direct: true });
    });

    it.each([
        ['counter', { counters: { clockMinutes: 100 } }],
        ['flag set', { counters: { hearts: 3 }, flagSets: { owls: [1, 0] } }],
    ])(
        'takes listed ids from the direct read even when the wrapper sent a stale %s',
        (_w, over) => {
            const s = { ...base, ...over };
            const fresh = {
                ...base,
                counters: { hearts: 3, clockMinutes: 360 },
                flagSets: { owls: [5, 0] },
            };
            const out = enrichBridgeState(s, fresh, MM);
            expect(out.counters?.clockMinutes).toBe(360);
            expect(out.flagSets).toEqual({ owls: [5, 0] });
        },
    );

    /* Regression: fixed ids couldn't say "the current scene's chests" (MM's chests:<scene>), so
     * a wrapper from before contract 4 sent none and they were never filled */
    describe('flag sets listed by prefix', () => {
        const chests = { flagSetPrefixes: ['chests:'] };
        const fresh = { ...base, flagSets: { 'chests:27': [2, 0, 0, 0], owls: [5, 0] } };

        it('needs the direct read only while the wrapper sends no set under the prefix', () => {
            expect(bridgeStateNeedsEnrich({ ...base, flagSets: { owls: [1] } }, chests)).toEqual({
                any: true,
                listed: true,
            });
            const sent = { ...base, flagSets: { 'chests:5': [0, 0, 0, 0] } };
            expect(bridgeStateNeedsEnrich(sent, chests).any).toBe(false);
        });

        it("fills every set the direct read has under it; the wrapper's others stand", () => {
            const out = enrichBridgeState({ ...base, flagSets: { owls: [1, 0] } }, fresh, chests);
            expect(out.flagSets).toEqual({ 'chests:27': [2, 0, 0, 0], owls: [1, 0] });
        });
    });

    it('adds actors only when the wrapper sent none', () => {
        const enemy = { id: 'e', label: 'Keese', x: 0, y: 0, z: 0 };
        const { enemies: _e, npcs: _n, ...noActors } = base;
        const fresh = { ...base, enemies: [enemy], flags: { direct: true } };
        const out = enrichBridgeState(noActors, fresh, {});
        expect(out.enemies).toEqual([enemy]);
        expect(out.flags).toEqual({ wrapper: true });
        expect(enrichBridgeState(base, fresh, {}).enemies).toEqual([]);
    });
});
