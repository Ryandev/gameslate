/**
 * A slot grid's columns: the layout's own number, but never more than it has slots, so a short
 * row (Quest Items' two cards in a grid of three) centres instead of leaving an empty column on
 * its right (ITEMS-11). Whether it's a grid of wide slots still follows the layout's number.
 */
export function slotGridColumns(declared: number, slotCount: number): string {
    const columns = Math.max(1, Math.min(declared, slotCount));
    return `repeat(${columns}, minmax(0, var(--slot-max)))`;
}
