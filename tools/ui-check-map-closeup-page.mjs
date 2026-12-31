/*
 * What tools/ui-check-map-closeup.mjs puts in the page (run by `page.evaluate`, so it uses nothing
 * outside itself): a watch on every picture the page makes and every address it asks for, so the
 * pure judges in ui-check-map-closeup-judges.mjs can look at what the Map did (MAP-612, MAP-616).
 */

/** `window.closeUpWatch`: `made` (every Image the page made), `asks` (each close picture's address
 * as it is set: its id, the zoom as a multiple of the whole map, whether the viewport's width changed in the last 140 ms), and
 * `held()` (the ids of the made close pictures that still hold a src, one decoding included; the
 * page's other pictures, the base map's among them, are not the Map's close ones and are left out). */
export function installWatch({ fitted }) {
    const made = [];
    const asks = [];
    const Native = window.Image;
    window.Image = class extends Native {
        constructor(...args) {
            super(...args);
            made.push(this);
        }
    };
    const idOf = value => /\/maps\/(close-[\w.-]+)\.\w+/.exec(String(value))?.[1];
    /* The page's own quiet time (useCloseUp's ZOOM_QUIET_MS, 150 ms) is counted from the last change of
     * the viewport's width. The stand-in's `is-zooming` class lasts longer, by a wait for a sharp
     * picture that a slow frame stretches, so it can't say when a zoom is under way (MAP-612). */
    const QUIET_FLOOR_MS = 140;
    let lastWidth = null;
    let zoomChangedAt = -Infinity;
    new window.MutationObserver(() => {
        const width = document.querySelector('.map-viewport')?.style.width ?? '';
        if (lastWidth !== null && width !== lastWidth) zoomChangedAt = window.performance.now();
        lastWidth = width;
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
    const nativeSrc = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, 'src');
    Object.defineProperty(window.HTMLImageElement.prototype, 'src', {
        ...nativeSrc,
        set(value) {
            const id = idOf(value);
            if (id !== undefined) {
                const width = parseFloat(
                    document.querySelector('.map-viewport')?.style.width ?? '',
                );
                asks.push({
                    id,
                    zoom: width / fitted,
                    zooming: window.performance.now() - zoomChangedAt < QUIET_FLOOR_MS,
                });
            }
            nativeSrc.set.call(this, value);
        },
    });
    window.closeUpWatch = {
        made,
        asks,
        held: () =>
            made.map(img => idOf(img.getAttribute('src') ?? '')).filter(id => id !== undefined),
    };
}
