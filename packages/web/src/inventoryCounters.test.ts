import { describe, expect, it } from 'vitest';
import { inventoryCountersFor, itemsInDisplayOrder } from './inventoryCounters.js';
import { state } from './testing/fixtures.js';

describe('inventory counters', () => {
    it('shows only what the game reports, padded and muted at zero', () => {
        const counters = inventoryCountersFor(
            state({ stats: { smallKeys: 0, skulltulas: 7 }, flags: { has_boss_key: true } }),
        );
        expect(counters.map(c => [c.label, c.value, c.muted])).toEqual([
            ['Small Key', '00', true],
            ['Boss Key', 'Yes', false],
            ['Skulltulas', '07', false],
        ]);
    });

    it('adds Rupees only while the row has room', () => {
        expect(inventoryCountersFor(state({ stats: { rupees: 99 } })).map(c => c.label)).toEqual([
            'Rupees',
        ]);
        const full = state({ stats: { smallKeys: 1, skulltulas: 1, strayFairies: 1, rupees: 9 } });
        expect(inventoryCountersFor(full).map(c => c.label)).not.toContain('Rupees');
        expect(inventoryCountersFor(null)).toEqual([]);
    });

    it('lists the equipped item first when asked', () => {
        const s = state({ inventory: ['bow', 'sword', 'shield'], equipped: 'sword' });
        expect(itemsInDisplayOrder(s, true)).toEqual(['sword', 'bow', 'shield']);
        expect(itemsInDisplayOrder(s, false)).toEqual(['bow', 'sword', 'shield']);
    });

    it("lists no items, rather than none held, while the game's inventory isn't read", () => {
        const { inventory: _read, ...unread } = state({ inventory: ['sword'] });
        expect(itemsInDisplayOrder(unread, true)).toBeUndefined();
        expect(itemsInDisplayOrder(null, true)).toEqual([]);
    });
});
