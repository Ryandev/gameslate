/** Asks until the answer is yes, or `maxMs` is over; whether it was ever yes. */
export function untilSo(
    ready: () => Promise<boolean> | boolean,
    o?: { pollMs?: number; maxMs?: number; sleep?: (ms: number) => Promise<void> },
): Promise<boolean>;

/** Reads until the reading stops changing (a smooth scroll that has arrived); the last reading. */
export function untilStill<T>(
    read: () => Promise<T> | T,
    o?: {
        pollMs?: number;
        stableMs?: number;
        maxMs?: number;
        sleep?: (ms: number) => Promise<void>;
    },
): Promise<T>;
