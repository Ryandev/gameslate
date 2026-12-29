import { pageControlsOf } from './arrowFocus.js';

/** How long a page's body may take to bring a control (a page that loads what it shows). */
const WAIT_MS = 5000;

/**
 * The first control of an opened Settings page's own body takes the focus (STEAMENTRY-14): at once
 * if the body has one, else when one appears, so long as nothing else has the focus by then (the
 * player moved, or a question opened). Never the crumbs above the body, which are not the page's
 * own: a body still loading leaves the focus where it is. Returns what stops the wait.
 */
export function focusFirstControlWhenReady(page: HTMLElement): () => void {
    const body = page.querySelector<HTMLElement>('.settings-card-body');
    if (body === null) return () => undefined;
    const attempt = (): boolean => {
        const first = pageControlsOf(body)[0];
        first?.focus({ preventScroll: true });
        return first !== undefined;
    };
    if (attempt()) return () => undefined;
    const nobody = () =>
        document.activeElement === null || document.activeElement === document.body;
    const watcher = new MutationObserver(() => {
        if (!nobody() || attempt()) watcher.disconnect();
    });
    watcher.observe(body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'disabled'],
    });
    const timer = setTimeout(() => watcher.disconnect(), WAIT_MS);
    return () => {
        watcher.disconnect();
        clearTimeout(timer);
    };
}
