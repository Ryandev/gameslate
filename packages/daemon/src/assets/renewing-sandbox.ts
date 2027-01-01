import { ASSET_LIMITS, type BuiltAsset } from '@mabelguide/sdk/host';
import { orHeldUp } from './held-up.js';
import type { openSandbox } from './job-listing.js';

/** Something that builds one asset (the job's own sandbox, or a builder thread). */
export interface AssetBuilder {
    build(id: string): Promise<BuiltAsset>;
    /* false once the builder can't build any more (its thread died); it then leaves the queue */
    isAlive(): boolean;
    close(): void;
}

/* A part's time is the wall's: one that ran out of it with less than half of it worked was held up. */
const HELD_UP_BUILD_MS = ASSET_LIMITS.callMs / 2;

/**
 * A sandbox for building that's replaced once it switches itself off (out of memory, over its
 * budget), so the asset that broke a limit fails alone instead of every asset after it. On the
 * PC, one MM map over its memory limit took 79 others down with it.
 */
export function renewingSandbox(open: () => Promise<ReturnType<typeof openSandbox>>) {
    /* none before the first part, and after one that couldn't be opened: never one already let go of */
    let current: ReturnType<typeof openSandbox> | null = null;
    const letGo = () => {
        const old = current;
        current = null;
        try {
            old?.sandbox.dispose();
        } finally {
            old?.inputs.close();
        }
    };
    return {
        async build(gameId: string, id: string): Promise<BuiltAsset> {
            current ??= await open();
            const { sandbox } = current;
            try {
                return orHeldUp(HELD_UP_BUILD_MS, () => sandbox.build(gameId, id));
            } finally {
                if (sandbox.switchedOff) letGo();
            }
        },
        close: letGo,
    };
}

/** A sandbox on this thread as a builder (one asset at a time). */
export function localBuilder(
    open: () => Promise<ReturnType<typeof openSandbox>>,
    gameId: string,
): AssetBuilder {
    const sandbox = renewingSandbox(open);
    return {
        build: id => sandbox.build(gameId, id),
        isAlive: () => true,
        close: () => sandbox.close(),
    };
}
