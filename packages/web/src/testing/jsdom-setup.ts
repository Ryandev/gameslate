/* jsdom does no layout, so it has no scrollIntoView; a component that brings itself into view
 * would throw in every test that renders it. A test about the scroll replaces this with its own. */
if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView !== 'function') {
    Element.prototype.scrollIntoView = () => undefined;
}

/* jsdom has no matchMedia either: a fine pointer and no media query matched, as on a desktop. A
 * test about a query (the demo's touch hint) replaces this with its own. */
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
    window.matchMedia = (query: string): MediaQueryList => {
        const list = new EventTarget();
        return Object.assign(list, {
            matches: false,
            media: query,
            onchange: null,
            addListener: () => undefined,
            removeListener: () => undefined,
        });
    };
}
