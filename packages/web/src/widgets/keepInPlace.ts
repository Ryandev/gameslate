/*
 * QUEST-83: the tapped picture stays under the finger. Closing the details that were open above it
 * moves it up the page; this scrolls by what it moved, in whatever scrolls it (the page, or an
 * ancestor with its own scroll), so what the player was pointing at is still there.
 */

/** What scrolls `el`: an ancestor with its own scroll, or null for the page. */
export function scroller(el: Element): Element | null {
    for (let p = el.parentElement; p; p = p.parentElement) {
        const { overflowY } = getComputedStyle(p);
        if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight)
            return p;
    }
    return null;
}

/** Scrolls so `el`'s top is again `topBefore` (from getBoundingClientRect before the change). */
export function keepInPlace(el: Element, topBefore: number): void {
    const moved = el.getBoundingClientRect().top - topBefore;
    if (moved === 0) return;
    const parent = scroller(el);
    if (parent) parent.scrollBy(0, moved);
    else window.scrollBy(0, moved);
}
