/*
 * What the app calls that a browser it opens on may lack (BROWSER-09, docs/specs/browser-check.md).
 * Each entry point imports this first. Lint refuses a newer call that isn't filled here.
 */

/** Safari 17, Chrome 120. Can go when nobody has a browser from before them. */
export function canParse(url: string | URL, base?: string | URL): boolean {
    try {
        return Boolean(new URL(url, base));
    } catch {
        /* Recovered: an address that doesn't parse is this function's "no". */
        return false;
    }
}

/** Safari 16, Chrome 103. Can go when nobody has a browser from before them. */
export function timeoutSignal(ms: number): AbortSignal {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), ms);
    return controller.signal;
}

/** Adds only what's missing: a browser's own is never replaced. */
export function fillMissing(
    url: Partial<Pick<typeof URL, 'canParse'>> = URL,
    signal: Partial<Pick<typeof AbortSignal, 'timeout'>> = AbortSignal,
): void {
    url.canParse ??= canParse;
    signal.timeout ??= timeoutSignal;
}

fillMissing();
