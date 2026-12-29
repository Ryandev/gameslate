import { useEffect, type RefObject } from 'react';
import { isTextEntry, pageControlsOf } from './arrowFocus.js';
import { labelOf } from './controlLabel.js';
import { usedKeys } from './keyedInput.js';

/*
 * The focus stays where the player pressed (STEAMENTRY-20): a switch pressed by a key or a controller
 * is disabled while the PC answers, or drawn again from its answer, and a browser then drops the focus
 * to the top of the page. Here the control that had it is found again, the same one if it is still
 * there, else the one of the same words and place, and takes it back, provided nobody else has
 * chosen a place since (nothing is in focus), the address is the same page, and the press was lately.
 */

/** How long after a press the PC's answer may redraw the page and the focus still be kept. */
export const KEEP_MS = 10_000;

interface Held {
    el: HTMLElement;
    words: string;
    nth: number;
    index: number;
    hash: string;
}

const wordsOf = (el: HTMLElement): string =>
    `${el.tagName}|${el.getAttribute('role') ?? ''}|${labelOf(el)}`;

/* the control's place among those of the same words: the 3rd "Allow" stays the 3rd */
function describe(page: Element, el: HTMLElement): Held {
    const all = pageControlsOf(page);
    const words = wordsOf(el);
    return {
        el,
        words,
        nth: all.filter(c => wordsOf(c) === words).indexOf(el),
        index: all.indexOf(el),
        hash: window.location.hash,
    };
}

/** The control that stands for `held` now: itself, else the same words in the same place. */
export function findAgain(page: Element, held: Held): HTMLElement | null {
    const all = pageControlsOf(page);
    if (all.includes(held.el)) return held.el;
    /* the control pressed is still in the page, only disabled while it saves: it takes the focus back
     * when it is enabled, and a twin of the same words (two folders called "Games") is not it */
    if (held.el.isConnected && page.contains(held.el)) return null;
    const same = all.filter(c => wordsOf(c) === held.words);
    return same[held.nth] ?? same[0] ?? null;
}

export function useKeptFocus(page: RefObject<HTMLElement | null>): void {
    useEffect(() => {
        const root = page.current;
        if (root === null) return undefined;
        let held: Held | null = null;
        let pressedAt = 0;
        const onFocusIn = (ev: FocusEvent) => {
            const el = ev.target;
            if (el instanceof HTMLElement && !isTextEntry(el)) held = describe(root, el);
        };
        const onPress = (ev: Event) => {
            const el = ev.target;
            if (ev instanceof KeyboardEvent && ev.key !== 'Enter' && ev.key !== ' ') return;
            /* a text field the player leaves is not given back to them */
            if (isTextEntry(el instanceof Element ? el : null)) return;
            if (el instanceof HTMLElement && root.contains(el) && usedKeys()) {
                held = describe(root, el);
                pressedAt = Date.now();
            }
        };
        const lost = () =>
            document.activeElement === null || document.activeElement === document.body;
        const watcher = new MutationObserver(() => {
            if (held === null || !lost() || Date.now() - pressedAt > KEEP_MS) return;
            if (held.hash !== window.location.hash || !usedKeys()) return;
            const back = findAgain(root, held);
            if (back === null) return;
            back.focus({ preventScroll: true });
            if (document.activeElement === back) held = describe(root, back);
        });
        watcher.observe(root, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['disabled', 'hidden', 'aria-hidden'],
        });
        root.addEventListener('focusin', onFocusIn);
        root.addEventListener('keydown', onPress, true);
        root.addEventListener('click', onPress, true);
        return () => {
            watcher.disconnect();
            root.removeEventListener('focusin', onFocusIn);
            root.removeEventListener('keydown', onPress, true);
            root.removeEventListener('click', onPress, true);
        };
    }, [page]);
}
