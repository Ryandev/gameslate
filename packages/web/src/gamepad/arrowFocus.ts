import { useEffect, type RefObject } from 'react';

/*
 * The arrow keys move the focus between a page's controls (STEAMENTRY-03): the controller's moves
 * arrive here as the same key presses (`usePad.ts`), so a keyboard and a pad share this one path.
 * The controls are those of the open question, if one is open, else of the page.
 */

const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
type Dir = 'up' | 'down' | 'left' | 'right';
const ARROWS = new Map<string, Dir>([
    ['ArrowUp', 'up'],
    ['ArrowDown', 'down'],
    ['ArrowLeft', 'left'],
    ['ArrowRight', 'right'],
]);

/** The key presses a controller made (a keyboard's are not in it): only these may leave a text field. */
export const padKeys = new WeakSet<Event>();

/* a control that uses the arrow keys itself: text, a slider, a list, a choice among radios */
function usesArrows(el: Element | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    if (el.isContentEditable) return true;
    if (el instanceof HTMLInputElement)
        return !['checkbox', 'button', 'submit', 'reset', 'file', 'image'].includes(el.type);
    return ['slider', 'listbox', 'menu', 'radio', 'tab'].includes(el.getAttribute('role') ?? '');
}

const visible = (el: HTMLElement): boolean => el.getAttribute('aria-hidden') !== 'true';

/** The controls the focus may move between: the open question's, else the page's. */
export function controlsOf(page: Element | null): HTMLElement[] {
    const modal = '[role="dialog"][aria-modal="true"]';
    const scope = page?.querySelector(modal) ?? document.querySelector(modal) ?? page;
    return [...(scope?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(visible);
}

const centreOf = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/* how far `to` lies in the direction (along), and how far off to the side (across) */
function offsets(from: HTMLElement, to: HTMLElement, dir: Dir): { along: number; across: number } {
    const a = centreOf(from);
    const b = centreOf(to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dir === 'down') return { along: dy, across: Math.abs(dx) };
    if (dir === 'up') return { along: -dy, across: Math.abs(dx) };
    return { along: dir === 'right' ? dx : -dx, across: Math.abs(dy) };
}

/** The control the focus moves to from `from`, in a direction: the nearest one that way, and where
 * nothing has a size (no layout) the next or previous in the page's order. */
export function nextControl(
    list: readonly HTMLElement[],
    from: HTMLElement | null,
    dir: Dir,
): HTMLElement | null {
    if (from === null || !list.includes(from)) return list[0] ?? null;
    if (!list.some(el => el.getBoundingClientRect().width > 0)) {
        return list[list.indexOf(from) + (dir === 'down' || dir === 'right' ? 1 : -1)] ?? null;
    }
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const el of list) {
        const { along, across } = offsets(from, el, dir);
        if (el === from || along <= 1) continue;
        if (along + across * 2 < bestScore) {
            bestScore = along + across * 2;
            best = el;
        }
    }
    return best;
}

/** The arrow keys move the focus inside `page` (or an open question). A key nothing can answer is left
 * to the browser, which scrolls with it. */
export function useArrowFocus(page: RefObject<HTMLElement | null>): void {
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            const dir = ARROWS.get(ev.key);
            if (dir === undefined || ev.defaultPrevented) return;
            if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
            const from =
                document.activeElement instanceof HTMLElement ? document.activeElement : null;
            if (usesArrows(from) && !padKeys.has(ev)) return;
            const to = nextControl(controlsOf(page.current), from, dir);
            if (to === null || to === from) return;
            ev.preventDefault();
            to.focus();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [page]);
}
