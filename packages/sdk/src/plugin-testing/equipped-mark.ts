import type { Catalogue } from '../catalogue/catalogue.js';
import { slotItemIds } from '../catalogue/catalogue.js';
import type { LiveSample } from './live-labels.js';

/*
 * For a plugin's own tests: a state whose `equipped` names an item that no page marks (TEMPLATE-43).
 * Items' "Gear" list is the only page that draws the equipped mark, and it leaves out what a slot grid
 * already shows (ITEMS-16). When a slot grid draws the mark itself, this rule goes: the item is then
 * marked where the grid draws it.
 */

/** A line for each sample whose equipped item is drawn by a slot grid. */
export function equippedMarkProblems(cat: Catalogue, samples: readonly LiveSample[]): string[] {
    return samples.flatMap(({ name, state }) => {
        const { equipped } = state;
        if (equipped === null || equipped === undefined) return [];
        return cat.inventoryLayouts.flatMap(layout =>
            layout.kind === 'slotGrid' &&
            layout.slots.some(slot => slotItemIds(slot).includes(equipped))
                ? [
                      `${name}: "${equipped}" is equipped, but slot grid "${layout.id}" draws it and no page marks it as equipped`,
                  ]
                : [],
        );
    });
}
