import { useEffect, type RefObject } from 'react';

/** How much of the screen's foot a box's top may sit in before it is scrolled up. */
const HEAD_ROOM = 120;

/**
 * Brings the open box into view on each tap (PADREF-74). One that opens past the screen's end
 * comes up, as an item's details do (ITEMS-05); one taller than the screen is moved only when its
 * top is off, so a long box scrolled to its end never takes the pad out of sight (2026-12-25).
 * `tap` changes on every tap, so another label of the open group counts too.
 */
export function useBoxInView(box: RefObject<HTMLElement | null>, isOpen: boolean, tap: unknown) {
    useEffect(() => {
        const el = box.current;
        if (!isOpen || !el || typeof el.scrollIntoView !== 'function') return;
        const { top, bottom } = el.getBoundingClientRect();
        const room = window.innerHeight;
        const tall = bottom - top > room;
        if (top < 0 || top > room - HEAD_ROOM || (!tall && bottom > room))
            el.scrollIntoView({
                /* "nearest" leaves a box bigger than the screen where it is, heading off it (PADREF-92) */
                block: tall ? 'start' : 'nearest',
                behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                    ? 'auto'
                    : 'smooth',
            });
    }, [box, isOpen, tap]);
}
