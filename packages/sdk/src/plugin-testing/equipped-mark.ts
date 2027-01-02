import type { Catalogue } from '../catalogue/catalogue.js';
import { slotItemIds } from '../catalogue/catalogue.js';
import type { LiveSample } from './live-labels.js';

/*
 * For a plugin's own tests: a state whose `equipped` names an item that no page marks (TEMPLATE-43).
 * A slot grid rims the item in use (ITEMS-114) and Items' "Gear" list, which lists the inventory, tags
 * it. So an equipped item is marked unless no slot grid holds it and the inventory doesn't list it.
 * (A Gear list also leaves out what a reference entry names, ITEMS-16; that isn't read here, so a
 * line is only ever a certain miss.)
 */

/** A line for each sample whose equipped item no slot grid draws and the inventory doesn't list. */
export function equippedMarkProblems(cat: Catalogue, samples: readonly LiveSample[]): string[] {
    const inGrid = new Set(
        cat.inventoryLayouts.flatMap(layout =>
            layout.kind === 'slotGrid' ? layout.slots.flatMap(slotItemIds) : [],
        ),
    );
    return samples.flatMap(({ name, state }) => {
        const { equipped } = state;
        if (equipped === null || equipped === undefined) return [];
        if (inGrid.has(equipped) || state.inventory?.includes(equipped) === true) return [];
        return [
            `${name}: "${equipped}" is equipped, but no slot grid draws it and the inventory does not list it, so no page marks it`,
        ];
    });
}
