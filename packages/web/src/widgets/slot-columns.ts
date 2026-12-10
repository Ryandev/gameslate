/**
 * A slot grid's columns. A short row (Quest Items' two cards in a grid of three) takes only its
 * slots' columns, each as wide as a full row's would be, so it centres at the same size instead
 * of leaving an empty column on its right or growing to fill it (ITEMS-11). A slot stops growing
 * at --slot-max (ITEMS-10); --slot-gap is the grid's gap (styles.css, .mm-mask-grid).
 */
export function slotGridColumns(declared: number, slotCount: number): string {
    const full = Math.max(1, declared);
    const columns = Math.max(1, Math.min(full, slotCount));
    const fullRowSlot = `calc((100% - ${full - 1} * var(--slot-gap)) / ${full})`;
    return `repeat(${columns}, min(var(--slot-max), ${fullRowSlot}))`;
}
