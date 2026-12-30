import { pageControlsOf } from './arrowFocus.js';
import { DIALOGS } from './dialogs.js';

/** How long a page's body may take to bring a control (a page that loads what it shows). */
const WAIT_MS = 5000;

/** How long after the page itself places the focus a press is ignored: a second press of a double
 * press must not land on the control the first one opened (STEAMENTRY-28). */
export const PLACED_QUIET_MS = 300;

/* the last control a wait (or the kept row) put the focus on, and when (monotonic clock) */
let lastPlaced: HTMLElement | null = null;
let lastPlacedAtMs = Number.NEGATIVE_INFINITY;

/** Notes that the page itself has just put the focus on `el`. */
export function notePlaced(el: HTMLElement): void {
    lastPlaced = el;
    lastPlacedAtMs = performance.now();
}

/** True for a press on the control the page itself put the focus on less than PLACED_QUIET_MS ago. */
export function pressedTooSoon(target: EventTarget | null): boolean {
    return (
        lastPlaced !== null &&
        target instanceof Node &&
        lastPlaced.contains(target) &&
        performance.now() - lastPlacedAtMs < PLACED_QUIET_MS
    );
}

/* what ends the wait: any press of the player's, a controller's A being a bare click */
const ENDS = ['keydown', 'pointerdown', 'click'];

/* nothing of the player's is in focus: nothing at all, or the button that opened Settings (the cog,
 * outside the page); a control of the page or a question's is theirs */
function isFree(page: HTMLElement): boolean {
    const at = document.activeElement;
    return (
        at === null || at === document.body || (!page.contains(at) && at.closest(DIALOGS) === null)
    );
}

/* the control placed stays the player's: one still there but disabled (a switch saving: the player's
 * press did that, and the next press must not land elsewhere), or the front list's first item, which a row
 * arriving later (what the PC is busy with) does not take the focus from */
function keeps(placed: HTMLElement | null, isList: boolean): boolean {
    if (placed === null) return false;
    return isList || (placed.isConnected && placed.matches(':disabled'));
}

/**
 * Where a page opened by a key or a controller puts the focus (STEAMENTRY-18, 19): the first control
 * of the page's own body, at once if it has one, else when one appears; the front list's first item.
 * Never a banner or toast above the page (they are reached by moving up). A body with no control at
 * all (Storage, with no map to delete) leaves the focus on the page's first control, the way back,
 * so a key always has somewhere to start and Escape and B work; a control arriving later takes it
 * from there, and nothing the player or a question has focused is taken. Returns what stops the wait.
 */
export function focusFirstControlWhenReady(page: HTMLElement): () => void {
    const body = page.querySelector<HTMLElement>('.settings-card-body');
    const scope = body ?? page;
    const nobody = () => isFree(page);
    let fallback: HTMLElement | null = null;
    let placed: HTMLElement | null = null;
    let touched = false;
    const attempt = (): boolean => {
        if (touched) return true;
        /* the crumb or control the previous page's wait placed is ours to take from too (#1100) */
        const mine =
            document.activeElement === fallback ||
            document.activeElement === placed ||
            document.activeElement === lastPlaced;
        if (!nobody() && !mine) return true;
        if (keeps(placed, body === null)) return true;
        const first = pageControlsOf(scope)[0];
        if (first !== undefined) {
            /* a control that arrives before the one placed (the page drew more of itself) is the first */
            if (first !== document.activeElement) {
                first.focus({ preventScroll: true });
                /* only a focus the page moved starts the quiet time: a redraw that finds it already there must not restart it */
                notePlaced(first);
            }
            placed = first;
            return false;
        }
        if (body !== null && fallback === null && nobody()) {
            fallback = pageControlsOf(page)[0] ?? null;
            fallback?.focus({ preventScroll: true });
            if (fallback !== null) notePlaced(fallback);
        }
        return false;
    };
    const watcher = new MutationObserver(() => {
        if (attempt()) end();
    });
    /* the player's own first key or touch is theirs: nothing is moved after it */
    let timer = 0;
    const end = () => {
        watcher.disconnect();
        clearTimeout(timer);
        for (const type of ENDS) window.removeEventListener(type, stop, true);
    };
    const stop = () => {
        touched = true;
        end();
    };
    for (const type of ENDS) window.addEventListener(type, stop, true);
    watcher.observe(scope, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'disabled'],
    });
    timer = window.setTimeout(stop, WAIT_MS);
    if (attempt()) end();
    return end;
}
