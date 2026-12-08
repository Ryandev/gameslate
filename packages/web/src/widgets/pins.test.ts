import { LandmarkSchema, type CollectibleEntry, type MapLandmark } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { pinMatchesEntry } from './pins.js';

const pin = (extra: Partial<MapLandmark>): MapLandmark => ({
    id: 'p',
    label: 'Pin',
    world: [0, 0, 0],
    ...extra,
});
const entry = (collectedBy?: CollectibleEntry['collectedBy']): CollectibleEntry => ({
    id: 'e',
    name: 'E',
    ...(collectedBy ? { collectedBy } : {}),
});

describe('pinMatchesEntry', () => {
    const gs = { bit: { set: 'gs', index: 12, mask: 2 } };

    it('matches pins carrying an identical collectedBy', () => {
        expect(pinMatchesEntry(pin({ collectedBy: gs }), entry(gs))).toBe(true);
        expect(pinMatchesEntry(pin({ collectedBy: { has: 'x' } }), entry(gs))).toBe(false);
    });

    it('never matches untracked entries or pins', () => {
        expect(pinMatchesEntry(pin({ collectedBy: gs }), entry())).toBe(false);
        expect(pinMatchesEntry(pin({}), entry(gs))).toBe(false);
    });

    it("doesn't decode a contract-3 pin's chestFlag (contract 4: collectedBy only)", () => {
        /* scene 85, chest flag 9 was matched to byte 85*4 + 1, mask 0x02 */
        const chest = { bit: { set: 'chests', index: 85 * 4 + 1, mask: 0x02 } };
        const old = LandmarkSchema.parse({ ...pin({}), chestFlag: 9 });
        expect(pinMatchesEntry(old, entry(chest))).toBe(false);
    });
});
