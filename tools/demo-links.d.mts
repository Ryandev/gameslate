/** Runs in the page: tells `window.mabelDefaultLink` of each drawn link in `colour`, once by its words. */
export function lookForLinks(everyMs: number): void;
/** The browser, telling `found` of each link in the browser's own colour on any page it opens (DEMO-82). */
export function watchLinks<B extends object>(browser: B, found: (where: string) => void): B;
