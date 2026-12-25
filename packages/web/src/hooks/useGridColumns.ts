import { useLayoutEffect, useState, type RefObject } from 'react';

/** The number of tracks a grid draws now: its computed `grid-template-columns`, at least 1. */
export function trackCount(template: string): number {
    /* a template not yet resolved to tracks (a test's DOM): `repeat(n, ...)` is n of them */
    const repeated = /^repeat\((\d+),/.exec(template.trim());
    if (repeated?.[1]) return Math.max(1, Number(repeated[1]));
    return Math.max(1, template.split(' ').filter(Boolean).length);
}

/**
 * How many columns an auto-fill grid has at its width (QUEST-81: the details must follow the last
 * picture of the tapped row, and only the browser knows where rows break). Re-read whenever the
 * grid's size changes.
 */
export function useGridColumns(ref: RefObject<HTMLElement | null>): number {
    const [columns, setColumns] = useState(1);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const read = () => setColumns(trackCount(getComputedStyle(el).gridTemplateColumns));
        read();
        /* a browser without it reads once; every one the app supports has it */
        if (typeof ResizeObserver === 'undefined') return;
        const watch = new ResizeObserver(read);
        watch.observe(el);
        return () => watch.disconnect();
    }, [ref]);
    return columns;
}
