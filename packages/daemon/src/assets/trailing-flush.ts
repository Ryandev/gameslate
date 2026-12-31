import createDebug from 'debug';
import { errorText } from '@mabelguide/sdk/host';
import { monotonicMs } from '@mabelguide/sources';
import type { ListsGap } from '@mabelguide/sdk/assets-core';

const debug = createDebug('mabel:assets');

/** the least time between two writes of the lists while parts land (ASSETS-71) */
const LISTS_GAP_MS = 1000;

/** the gap the daemon's build gives the writer; `now` is a test's clock */
export function daemonListsGap(now: () => number = monotonicMs): ListsGap {
    return { gapMs: LISTS_GAP_MS, now };
}

/** runs `fn` after `ms` and returns what cancels it */
export type Later = (fn: () => void, ms: number) => () => void;

/* the default: a timer that never keeps the process alive */
const unrefTimer: Later = (fn, ms) => {
    const timer = setTimeout(fn, ms);
    timer.unref();
    return () => clearTimeout(timer);
};

interface Holder {
    /** ms until the lists held back are due, null when none are held back */
    heldBackMs(): number | null;
    flush(): void;
}

/*
 * A part whose list write the gap held back arms one timer for when the gap ends, so the Map isn't
 * left without that place until the next part or the end of the build (ASSETS-73).
 */
export class TrailingFlush {
    private cancel: (() => void) | null = null;

    constructor(
        private readonly writer: Holder,
        private readonly later: Later = unrefTimer,
    ) {}

    /** after a part was stored: arms the timer unless one is armed already */
    arm(): void {
        if (this.cancel) return;
        const wait = this.writer.heldBackMs();
        if (wait === null) return;
        this.cancel = this.later(() => {
            this.cancel = null;
            try {
                this.writer.flush();
            } catch (e) {
                /* Recovered: the lists stay due, and the flush that ends the build writes them
                 * again, or fails there, where the run reports it. */
                debug(`trailing write of the lists failed: ${errorText(e)}`);
            }
        }, wait);
    }

    /** the build ended: no timer left armed */
    stop(): void {
        this.cancel?.();
        this.cancel = null;
    }
}
