/*
 * What tools/ui-check-map-closeup.mjs puts in the page (run by `page.evaluate`, so it uses nothing
 * outside itself): a watch on every picture the page makes and every address it asks for, so the
 * pure judges in ui-check-map-closeup-judges.mjs can look at what the Map did (MAP-612, MAP-616).
 */

/** `window.closeUpWatch`: `made` (every Image the page made), `asks` (each close picture's address
 * as it is set: its id, the zoom as a multiple of the whole map, whether a zoom is going), and
 * `held()` (the ids of the made pictures that still hold a src, one decoding included). */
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
                    zooming: document.querySelector('.is-zooming') !== null,
                });
            }
            nativeSrc.set.call(this, value);
        },
    });
    window.closeUpWatch = {
        made,
        asks,
        held: () =>
            made
                .filter(img => img.hasAttribute('src'))
                .map(img => idOf(img.getAttribute('src')) ?? '?'),
    };
}
