import { useEffect, type RefObject } from 'react';
import { openModal } from './dialogs.js';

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

/** A control the player types in: text, a number, a search, a note. */
export function isTextEntry(el: Element | null): boolean {
    if (el instanceof HTMLTextAreaElement) return true;
    if (!(el instanceof HTMLElement)) return false;
    if (el.isContentEditable) return true;
    return (
        el instanceof HTMLInputElement &&
        !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image', 'range'].includes(
            el.type,
        )
    );
}

/* a control that uses the arrow keys itself: text (a line of it keeps only Left and Right, so Up and
 * Down move on), a list, a slider. A choice among radios (ChoiceRows) says itself when it keeps a key. */
function usesArrows(el: Element | null, dir: Dir): boolean {
    if (!(el instanceof HTMLElement)) return false;
    if (el instanceof HTMLSelectElement) return true;
    if (el instanceof HTMLInputElement && el.type === 'radio') return false;
    if (el instanceof HTMLInputElement && el.type === 'range') return true;
    if (isTextEntry(el)) {
        const oneLine = el instanceof HTMLInputElement;
        return !(oneLine && (dir === 'up' || dir === 'down'));
    }
    const role = el.getAttribute('role') ?? '';
    if (role === 'tab' || role === 'radio') return keepsKey(el, dir);
    return ['slider', 'listbox', 'menu'].includes(role);
}

/* a row of tabs or choices keeps the keys along it: Left and Right in a horizontal one (the default),
 * Up and Down in one that says it is vertical; the other two leave it as from any control (STEAMENTRY-34) */
function keepsKey(el: HTMLElement, dir: Dir): boolean {
    const vertical =
        el.closest('[role=tablist], [role=radiogroup]')?.getAttribute('aria-orientation') ===
        'vertical';
    return vertical === (dir === 'up' || dir === 'down');
}

/* a control the player can't see can't take the focus: hidden, inert, in a closed details, under
 * aria-hidden, or (where there is layout) with no box */
const shut = (el: HTMLElement): boolean => {
    if (el.closest('[hidden], [inert], [aria-hidden="true"]') !== null) return true;
    const closed = el.closest('details:not([open])');
    return closed !== null && !(el.tagName === 'SUMMARY' && el.parentElement === closed);
};

/* what a list of controls is made of: the visible ones, in page order */
function visibleOf(scope: Element | null | undefined): HTMLElement[] {
    const all = [...(scope?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
        el => !shut(el),
    );
    const laidOut = all.some(el => el.getClientRects().length > 0);
    return laidOut ? all.filter(el => el.getClientRects().length > 0) : all;
}

/** The controls of the page itself (the first of them is where the Steam entry starts). */
export const pageControlsOf = (page: Element | null): HTMLElement[] => visibleOf(page);

/** The controls the focus may move between: the open question's, else the banners above the page
 * (the bar's links, each in page order before it) and the page's. */
export function controlsOf(page: Element | null): HTMLElement[] {
    const modal = openModal(page);
    if (modal !== null) return visibleOf(modal);
    const banners = document.querySelector('[data-banners]');
    return [...visibleOf(banners), ...visibleOf(page)];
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

/* the empty space between the two boxes along the direction (0 where they overlap along it) */
function gapBetween(from: HTMLElement, to: HTMLElement, dir: Dir): number {
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    if (dir === 'down') return Math.max(0, b.top - a.bottom);
    if (dir === 'up') return Math.max(0, a.top - b.bottom);
    return Math.max(0, dir === 'right' ? b.left - a.right : a.left - b.right);
}

/* whether two boxes share some height */
function linesOverlap(a: HTMLElement, b: HTMLElement): boolean {
    const r = a.getBoundingClientRect();
    const q = b.getBoundingClientRect();
    return r.top < q.bottom && q.top < r.bottom;
}

/** How much further than the nearest row (or column) a control may lie and still be in it. */
const SAME_ROW_PX = 12;

/** The control the focus moves to from `from`, in a direction: the nearest row (or column) that
 * way, and the nearest control inside it, so a button beside the one in focus on the next row is
 * not skipped for a wide control two rows down (#1073). Where nothing has a size (no layout) it is
 * the next or previous in the page's order. */
export function nextControl(
    list: readonly HTMLElement[],
    from: HTMLElement | null,
    dir: Dir,
): HTMLElement | null {
    if (from === null || !list.includes(from)) return list[0] ?? null;
    if (!list.some(el => el.getBoundingClientRect().width > 0)) {
        return list[list.indexOf(from) + (dir === 'down' || dir === 'right' ? 1 : -1)] ?? null;
    }
    const forward = list.filter(el => el !== from && offsets(from, el, dir).along > 1);
    /* sideways, the controls on the same line come first (a wide one on a lower line is not "right");
     * up and down, those on another line (one beside, a few px taller or shorter, is not below) */
    const sideways = dir === 'left' || dir === 'right';
    const preferred = forward.filter(el => linesOverlap(from, el) === sideways);
    /* Right and Left stay on their line: with nothing beside, they move nowhere, not to a button on a lower
     * line that happens to lie to the right of the row's middle (a wide one is not "right") */
    if (sideways && preferred.length === 0) return null;
    const ahead = (preferred.length > 0 ? preferred : forward).map(el => ({
        el,
        gap: gapBetween(from, el, dir),
        ...offsets(from, el, dir),
    }));
    const nearest = Math.min(...ahead.map(c => c.gap));
    const row = ahead.filter(c => c.gap <= nearest + SAME_ROW_PX);
    row.sort((a, b) => a.across - b.across || a.along - b.along);
    return row[0]?.el ?? null;
}

/* where a key goes from `from`: on from the page's control in focus; with nothing of the page in focus,
 * the first control of the page, not a toast or banner above it, which moving up reaches (STEAMENTRY-19) */
function target(page: Element | null, from: HTMLElement | null, dir: Dir): HTMLElement | null {
    const list = controlsOf(page);
    if (from !== null && list.includes(from)) return nextControl(list, from, dir);
    return (openModal(page) === null ? pageControlsOf(page) : list)[0] ?? null;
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
            if (usesArrows(from, dir) && !padKeys.has(ev)) return;
            const to = target(page.current, from, dir);
            if (to === null || to === from) return;
            to.focus();
            /* only a move that happened is the key's: a control that took no focus leaves the key to the browser */
            if (document.activeElement === to) ev.preventDefault();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [page]);
}
