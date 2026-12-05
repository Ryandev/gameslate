import { variantShuffling } from '@gameslate/sdk';
import { TS2_ITEM_IDS } from './ids.js';
import {
    decodeTimeSplitters2Snapshot,
    MODE_STORY,
    type TimeSplitters2RawSnapshot,
} from './decode.js';
import { describe, expect, it } from 'vitest';
import pack from './pack.js';

const snapshot: TimeSplitters2RawSnapshot = {
    timestamp: 0,
    frame: 0,
    levelId: 35,
    gameMode: MODE_STORY,
    difficulty: 0,
    pauseState: 0,
    hasLocalPlayer: true,
    playerState: 0,
    pos: null,
    yawDeg: 0,
    roomId: undefined,
    health: 30,
    maxHealth: 40,
    armor: 10,
    maxArmor: 40,
    rightWeaponId: 0,
    leftWeaponId: 0,
    carriedItemIds: [],
    objectiveStatuses: [],
};

describe('timesplitters-2 pack ↔ decoder', () => {
    it('emits every catalogue counter, health and shield as percents', () => {
        const state = decodeTimeSplitters2Snapshot(snapshot);
        expect(pack.catalogue.counters.map(c => [c.id, state.counters?.[c.id]])).toEqual([
            ['healthPct', 75],
            ['shieldPct', 25],
        ]);
    });

    it('decodes a variant the pack declares, as plain (curated hints apply)', () => {
        expect(variantShuffling(decodeTimeSplitters2Snapshot(snapshot), pack.catalogue)).toBe(
            'plain',
        );
    });

    it('every catalogue item is an id the decoder can emit', () => {
        const emittable = new Set(Object.values(TS2_ITEM_IDS));
        expect(pack.catalogue.items.map(i => i.id).filter(id => !emittable.has(id))).toEqual([]);
    });
});
