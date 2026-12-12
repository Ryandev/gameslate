import { useLayoutEffect, useState, type RefObject } from 'react';

/* Whether a place's floor buttons fit on one line beside the map's tools (MAP-16). */

/** `space`: the room the floors have; `row`: the buttons laid out on one line, unwrapped. */
export type FloorsFitElements = { space: HTMLElement; row: HTMLElement };

/**
 * Reports whether the row fits the space, now and on every change, until the returned stop is
 * called. Injected so a test can say either without a layout engine.
 */
export type FloorsFitWatcher = (
    els: FloorsFitElements,
    onChange: (fits: boolean) => void,
) => () => void;

/** From the real layout: on a resize of either element, the window's, or a rotation. */
export const watchFloorsFitByLayout: FloorsFitWatcher = ({ space, row }, onChange) => {
    /* unrounded widths: offsetWidth and clientWidth round, so a row 0.4 px too wide passed */
    const measure = () =>
        onChange(row.getBoundingClientRect().width <= space.getBoundingClientRect().width);
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    /* jsdom has no ResizeObserver (and lays nothing out); every browser the app supports has one */
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(space);
    ro?.observe(row);
    return () => {
        window.removeEventListener('resize', measure);
        window.removeEventListener('orientationchange', measure);
        ro?.disconnect();
    };
};

/**
 * Whether the floors fit, measured before paint so the buttons never flash before a dropdown.
 * `floorsKey` changes with the floors' labels, so new floors are measured again.
 */
export function useFloorsFit(
    watch: FloorsFitWatcher,
    spaceRef: RefObject<HTMLElement | null>,
    rowRef: RefObject<HTMLElement | null>,
    floorsKey: string,
): boolean {
    const [fits, setFits] = useState(true);
    useLayoutEffect(() => {
        const space = spaceRef.current;
        const row = rowRef.current;
        if (!space || !row) return undefined;
        return watch({ space, row }, setFits);
    }, [watch, spaceRef, rowRef, floorsKey]);
    return fits;
}
