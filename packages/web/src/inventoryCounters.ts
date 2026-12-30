import type { Catalogue, GameState } from '@mabelguide/sdk';
import { counterRowViews } from '@mabelguide/sdk';
import type { InventoryCounter } from './panels/InventoryPanel.js';

/** The key and token counters the Inventory panel shows for this state: the pack's counter row. */
export function inventoryCountersFor(
    catalogue: Catalogue | undefined,
    state: GameState | null,
): InventoryCounter[] {
    if (!catalogue || !state) return [];
    return counterRowViews(catalogue, state).map(view => ({
        label: view.label,
        value: view.value,
        muted: view.muted,
        ...(view.icon !== undefined ? { iconId: view.icon } : {}),
        ...(view.counter !== undefined ? { counterId: view.counter } : {}),
        ...(view.packError !== undefined ? { packError: view.packError } : {}),
    }));
}

/** Inventory ids as the panel lists them: the equipped item first when the player asks for it.
 * Undefined when no inventory is read: no game yet, or the game isn't reporting it now. */
export function itemsInDisplayOrder(
    state: GameState | null,
    equippedFirst: boolean,
): string[] | undefined {
    const items = state?.inventory;
    if (!items || !equippedFirst) return items;
    const rank = (id: string) => (state?.equipped === id ? 0 : 1);
    return [...items].sort((a, b) => rank(a) - rank(b));
}
