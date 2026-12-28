import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { keepInPlace } from './keepInPlace.js';

/*
 * QUEST-81, QUEST-83, QUEST-88: what a grid of pictures shares, the enemy grid and a slot grid
 * alike. The details of the tapped picture are a full-width row of the grid right under its row,
 * with a mark pointing at the picture; the tapped picture stays where it was.
 */

/** The details row: full width, brought into view, its pointer mark `tip` percent across. */
export function RowDetails({
    scrollKey,
    tip,
    className = '',
    id,
    label,
    children,
}: {
    /** what is open: the row scrolls into view when it opens or moves */
    scrollKey: string;
    tip: number;
    className?: string;
    id?: string;
    label: string;
    children: ReactNode;
}) {
    /* what opens comes into view (design rule 11 of the UI checklist) */
    const ref = useScrolledIntoView<HTMLDivElement>(scrollKey, true);
    /* a custom property is not a typed style */
    useLayoutEffect(() => {
        ref.current?.style.setProperty('--actor-tip', `${tip}%`);
    }, [ref, tip]);
    return (
        <div
            ref={ref}
            id={id}
            className={`actor-details ${className}`}
            role="region"
            aria-label={label}
        >
            {children}
        </div>
    );
}

/**
 * Keeps the tapped picture under the finger (QUEST-83): call the returned function from the tap
 * with the tapped element's key and element, before the state changes; once the grid has drawn
 * for `openKey` it scrolls by how far that picture moved. Pictures carry `data-tile={key}`.
 */
export function useKeepInPlace(
    grid: RefObject<HTMLElement | null>,
    openKey: string | null,
): (key: string, el: HTMLElement) => void {
    const before = useRef<{ key: string; top: number } | null>(null);
    useLayoutEffect(() => {
        const was = before.current;
        before.current = null;
        if (!was) return;
        const now = grid.current?.querySelectorAll('[data-tile]') ?? [];
        const el = [...now].find(n => n.getAttribute('data-tile') === was.key);
        if (el) keepInPlace(el, was.top);
    }, [grid, openKey]);
    return (key, el) => {
        before.current = {
            key,
            top: (el.closest('[data-tile]') ?? el).getBoundingClientRect().top,
        };
    };
}
