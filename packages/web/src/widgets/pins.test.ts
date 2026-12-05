import type { CollectibleEntry, MapLandmark } from '@gameslate/sdk';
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

    it('matches legacy Gold Skulltula pins by area and mask', () => {
        expect(pinMatchesEntry(pin({ gsFlag: { index: 12, mask: 2 } }), entry(gs))).toBe(true);
        expect(pinMatchesEntry(pin({ gsFlag: { index: 12, mask: 4 } }), entry(gs))).toBe(false);
    });

    it('matches legacy chest pins by in-scene flag (scene*4 + flag>>3 layout)', () => {
        /* scene 85, chest flag 9 → byte 85*4 + 1, mask 0x02 */
        const chest = { bit: { set: 'chests', index: 85 * 4 + 1, mask: 0x02 } };
        expect(pinMatchesEntry(pin({ chestFlag: 9 }), entry(chest))).toBe(true);
        expect(pinMatchesEntry(pin({ chestFlag: 8 }), entry(chest))).toBe(false);
    });

    it('never matches untracked entries', () => {
        expect(pinMatchesEntry(pin({ gsFlag: { index: 0, mask: 1 } }), entry())).toBe(false);
    });
});
