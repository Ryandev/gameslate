/**
 * Runs `read` now and again `periodMs` after each answer, never while an answer is still awaited
 * (SETTINGS-640): a slow PC is asked one thing at a time. A failed read is the caller's to say
 * (`read` handles its own failure); the next one is still asked. Returns what stops it.
 */
export function pollAfterAnswer(read: () => Promise<void>, periodMs: number): () => void {
    let stopped = false;
    let timer: number | undefined;
    const next = (): void => {
        /* `read` answers its own failure, so nothing is left to handle here */
        void read().then(() => {
            if (!stopped) timer = window.setTimeout(next, periodMs);
        });
    };
    next();
    return () => {
        stopped = true;
        window.clearTimeout(timer);
    };
}
