import { describe, expect, it } from 'vitest';
import { inventoryCountersFor, itemsInDisplayOrder } from './inventoryCounters.js';
import { packData, state } from './testing/fixtures.js';

describe('inventory counters', () => {
    const { catalogue } = packData({
        counters: [
            { id: 'keys', label: 'Keys', icon: 'key' },
            { id: 'coins', label: 'Coins' },
        ],
        counterRow: [
            { kind: 'count', counter: 'keys', label: 'Key' },
            { kind: 'held', id: 'big_key', label: 'Big Key', held: { flag: 'big' } },
            { kind: 'count', counter: 'coins' },
        ],
    });

    it("shows the pack's counter row, with the counter each cell opens", () => {
        const counters = inventoryCountersFor(
            catalogue,
            state({ counters: { keys: 0, coins: 7 }, flags: { big: true } }),
        );
        expect(counters).toEqual([
            { label: 'Key', value: '00', muted: true, iconId: 'key', counterId: 'keys' },
            { label: 'Big Key', value: 'Yes', muted: false },
            { label: 'Coins', value: '07', muted: false, counterId: 'coins' },
        ]);
    });

    it('is empty with no pack, no state, or a pack without a counter row', () => {
        const s = state({ counters: { keys: 1 } });
        expect(inventoryCountersFor(undefined, s)).toEqual([]);
        expect(inventoryCountersFor(catalogue, null)).toEqual([]);
        expect(inventoryCountersFor(packData().catalogue, s)).toEqual([]);
    });

    it('lists the equipped item first when asked', () => {
        const s = state({ inventory: ['bow', 'sword', 'shield'], equipped: 'sword' });
        expect(itemsInDisplayOrder(s, true)).toEqual(['sword', 'bow', 'shield']);
        expect(itemsInDisplayOrder(s, false)).toEqual(['bow', 'sword', 'shield']);
    });

    it("lists no items, rather than none held, while the game's inventory isn't read", () => {
        const { inventory: _read, ...unread } = state({ inventory: ['sword'] });
        expect(itemsInDisplayOrder(unread, true)).toBeUndefined();
        expect(itemsInDisplayOrder(null, true)).toBeUndefined();
    });
});
