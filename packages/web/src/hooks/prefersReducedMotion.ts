/** Whether the device asks for less motion ("reduce motion"). */
export function prefersReducedMotion(): boolean {
    /* a browser that can't be asked (and jsdom) states no preference, which is motion on */
    return (
        typeof globalThis.matchMedia === 'function' &&
        globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
}
