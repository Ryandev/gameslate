/*
 * QUEST-80, QUEST-81: where the details of a tapped picture sit in a grid of `columns` pictures.
 * They open as a full-width row of the grid, placed after the last picture of the tapped
 * picture's own row, so the rows below move down and the picture stays where it was.
 */

/** The index of the picture the details follow: the last of the tapped one's row (or the last). */
export function detailsAfter(openIndex: number, columns: number, count: number): number {
    const cols = Math.max(1, columns);
    return Math.min((Math.floor(openIndex / cols) + 1) * cols - 1, count - 1);
}

/** How far across the details' width the tapped picture's centre is, 0 to 100. */
export function tipPercent(openIndex: number, columns: number): number {
    const cols = Math.max(1, columns);
    return Math.round(((openIndex % cols) + 0.5) * (10000 / cols)) / 100;
}

/** The picture an arrow key moves to from `index`, kept inside the grid (QUEST-86). */
export function arrowTarget(key: string, index: number, columns: number, count: number): number {
    const cols = Math.max(1, columns);
    const step: Record<string, number> = {
        ArrowRight: 1,
        ArrowLeft: -1,
        ArrowDown: cols,
        ArrowUp: -cols,
    };
    const next = index + (step[key] ?? 0);
    if (next >= 0 && next < count) return next;
    /* down into a shorter last row lands on its last picture, not nowhere */
    const lastRowStart = Math.floor((count - 1) / cols) * cols;
    return key === 'ArrowDown' && index < lastRowStart ? count - 1 : index;
}
