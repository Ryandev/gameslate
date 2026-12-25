import { useCallback, useEffect, useRef, useState } from 'react';

/** What a phone is when nothing is measured yet (a test, a first paint): the narrow drawing. */
const UNMEASURED = 360 - 24;

/** An element's width in px, kept as it resizes; `UNMEASURED` until it has one. */
export function useMeasuredWidth<T extends HTMLElement>() {
    const el = useRef<T | null>(null);
    const [width, setWidth] = useState(UNMEASURED);
    const observer = useRef<ResizeObserver | null>(null);
    const ref = useCallback((node: T | null) => {
        observer.current?.disconnect();
        observer.current = null;
        el.current = node;
        if (node === null) return;
        const read = () => {
            const w = node.getBoundingClientRect().width;
            if (w > 0) setWidth(Math.round(w));
        };
        read();
        if (typeof ResizeObserver === 'function') {
            observer.current = new ResizeObserver(read);
            observer.current.observe(node);
        }
    }, []);
    useEffect(() => () => observer.current?.disconnect(), []);
    return [ref, width] as const;
}
