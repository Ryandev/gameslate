/** What a page and a context share here (Playwright's `Page`, `BrowserContext`). */
interface Routed {
    unrouteAll(options: { behavior: 'ignoreErrors' }): Promise<void>;
    close(): Promise<void>;
}

/** Closes a page or a context whose route handlers may still be fetching. */
export function closeRouted(target: Routed & { pages?(): Routed[] }): Promise<void>;
