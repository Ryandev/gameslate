import { vi } from 'vitest';

/*
 * jsdom lays nothing out, so a test of the floor dropdown (MAP-16) says how wide the floor
 * buttons are on one line and how much room they have. Restored by `vi.restoreAllMocks()`.
 */
export function stubFloorWidths({ rowPx, roomPx }: { rowPx: number; roomPx: number }): void {
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    spy.mockImplementation(function (this: Element) {
        if (this.classList.contains('floor-measure')) return new DOMRect(0, 0, rowPx, 30);
        if (this.classList.contains('map-floors')) return new DOMRect(0, 0, roomPx, 30);
        /* everything else as jsdom has it: nothing laid out */
        return new DOMRect(0, 0, 0, 0);
    });
}
