/**
 * One read of the PC at a time (SETTINGS-640), shared by every reader on the page.
 * `join` is for a poll: it takes the read going, or starts one. `fresh` is for a read after a
 * change: the read going may have begun before it, so it waits for that one and reads once more,
 * for every change made meanwhile. Neither ever has two requests going.
 */
export function singleFlight<T>(read: () => Promise<T>): {
    join: () => Promise<T>;
    fresh: () => Promise<T>;
} {
    let going: Promise<T> | null = null;
    let afterGoing: Promise<T> | null = null;
    const join = (): Promise<T> => {
        if (going === null) {
            going = read().finally(() => {
                going = null;
            });
        }
        return going;
    };
    const fresh = (): Promise<T> => {
        if (going === null) return join();
        afterGoing ??= going
            /* the read going fails for its own asker; this one is a new read either way */
            .catch(() => undefined)
            .then(() => {
                afterGoing = null;
                return join();
            });
        return afterGoing;
    };
    return { join, fresh };
}
