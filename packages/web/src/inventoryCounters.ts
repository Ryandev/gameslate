import type { GameState } from '@gameslate/sdk';
import type { InventoryCounter } from './panels/InventoryPanel.js';

/** Most counters before Rupees is left out, so the counter row stays one line. */
const RUPEES_IF_FEWER_THAN = 3;

const twoDigits = (n: number) => String(n).padStart(2, '0');

/** The key and collectible counters the Inventory panel shows for this state. */
export function inventoryCountersFor(state: GameState | null): InventoryCounter[] {
    if (!state) return [];
    const st = state.stats ?? {};
    const out: InventoryCounter[] = [];
    if (st.smallKeys !== undefined) {
        out.push({
            label: 'Small Key',
            value: twoDigits(st.smallKeys),
            muted: st.smallKeys === 0,
            iconId: 'small_key',
        });
    }
    if (state.flags?.has_boss_key !== undefined) {
        const hasBossKey =
            state.inventory?.includes('boss_key') === true || Boolean(state.flags.has_boss_key);
        out.push({
            label: 'Boss Key',
            value: hasBossKey ? 'Yes' : '—',
            muted: !hasBossKey,
            iconId: 'boss_key',
        });
    }
    if (st.skulltulas !== undefined) {
        out.push({
            label: 'Skulltulas',
            value: twoDigits(st.skulltulas),
            muted: st.skulltulas === 0,
            iconId: 'gold_skulltula',
        });
    }
    if (st.strayFairies !== undefined) {
        out.push({
            label: 'Stray Fairies',
            value: twoDigits(st.strayFairies),
            muted: st.strayFairies === 0,
        });
    }
    if (st.rupees !== undefined && out.length < RUPEES_IF_FEWER_THAN) {
        out.push({ label: 'Rupees', value: String(st.rupees) });
    }
    return out;
}

/** Inventory ids as the panel lists them: the equipped item first when the player asks for it.
 * Undefined when the game's inventory isn't read now; no game yet holds nothing. */
export function itemsInDisplayOrder(
    state: GameState | null,
    equippedFirst: boolean,
): string[] | undefined {
    if (!state) return [];
    const items = state.inventory;
    if (!items || !equippedFirst) return items;
    const rank = (id: string) => (state.equipped === id ? 0 : 1);
    return [...items].sort((a, b) => rank(a) - rank(b));
}
