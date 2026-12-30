import type { CollectibleEntry, MapLandmark } from '@mabelguide/sdk';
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

    /* Regression: compared as JSON text, so the same condition with its keys in another order
     * (a registry file written by hand) didn't match */
    it('matches a collectedBy whose keys come in another order', () => {
        const reordered = { bit: { mask: 2, index: 12, set: 'gs' } };
        expect(pinMatchesEntry(pin({ collectedBy: reordered }), entry(gs))).toBe(true);
        const all = { all: [gs, { has: 'x' }] };
        expect(pinMatchesEntry(pin({ collectedBy: all }), entry({ all: [{ has: 'x' }, gs] }))).toBe(
            false,
        );
    });

    it("doesn't decode a contract-3 pin's chestFlag (contract 4: collectedBy only)", () => {
        /* scene 85, chest flag 9 was matched to byte 85*4 + 1, mask 0x02; such a pin no longer
         * parses (LandmarkSchema), so it is built here as an old registry file held it */
        const chest = { bit: { set: 'chests', index: 85 * 4 + 1, mask: 0x02 } };
        const old = { ...pin({}), chestFlag: 9 } as unknown as MapLandmark;
        expect(pinMatchesEntry(old, entry(chest))).toBe(false);
    });
});
