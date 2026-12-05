import type { GameState } from '@gameslate/sdk';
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
const MM = ['clockMinutes', 'owlFlags'];

describe('bridge state enrichment', () => {
    it('leaves a complete wrapper state alone', () => {
        const s = { ...base, stats: { clockMinutes: 1, owlFlags: 2 } };
        expect(bridgeStateNeedsEnrich(s, MM).any).toBe(false);
        expect(bridgeStateNeedsEnrich(base, []).any).toBe(false);
    });

    it('fills the listed stats and flags from the direct read; wrapper wins elsewhere', () => {
        const s = { ...base, stats: { hearts: 3 } };
        const fresh = {
            ...base,
            stats: { hearts: 9, clockMinutes: 360, owlFlags: 5 },
            flags: { wrapper: false, direct: true },
        };
        expect(bridgeStateNeedsEnrich(s, MM)).toEqual({ any: true, stats: true });
        const out = enrichBridgeState(s, fresh, MM);
        expect(out.stats).toEqual({ hearts: 3, clockMinutes: 360, owlFlags: 5 });
        expect(out.flags).toEqual({ wrapper: true, direct: true });
    });

    it('takes listed stats from the direct read even when the wrapper sent a stale one', () => {
        const s = { ...base, stats: { clockMinutes: 100 } };
        const fresh = { ...base, stats: { clockMinutes: 360, owlFlags: 5 } };
        expect(enrichBridgeState(s, fresh, MM).stats).toEqual({ clockMinutes: 360, owlFlags: 5 });
    });

    it('adds actors only when the wrapper sent none', () => {
        const enemy = { id: 'e', label: 'Keese', x: 0, y: 0, z: 0 };
        const { enemies: _e, npcs: _n, ...noActors } = base;
        const fresh = { ...base, enemies: [enemy], flags: { direct: true } };
        const out = enrichBridgeState(noActors, fresh, []);
        expect(out.enemies).toEqual([enemy]);
        expect(out.flags).toEqual({ wrapper: true });
        expect(enrichBridgeState(base, fresh, []).enemies).toEqual([]);
    });
});
