import type { ProblemRecord } from '@mabelguide/sdk';
import { monotonicMs, type GamePlugin } from '@mabelguide/sources';

/** Milliseconds until a game whose reading stopped is tried again: 0 when it is tried at every read,
 * null when it isn't until the game is started again (REPORTS-61). */
export type NextTry = number | null;

/* how often a stopped game's next try is asked for again */
export const NEXT_TRY_LOOK_MS = 1000;
/* the same try, told and asked for a moment apart */
const SAME_TRY_MS = 2000;

type Source = Pick<GamePlugin, 'gameId' | 'switchedOff'> & { readonly pluginId: string };

/** When the game of a failed read is tried again, as the core's own count of restarts has it. */
export function nextTryOf(sources: readonly Source[], record: ProblemRecord): NextTry {
    if (record.source !== 'plugin') return 0;
    const { plugin, problem } = record;
    const source = sources.find(
        ({ pluginId, gameId }) => pluginId === plugin.id && gameId === problem.gameId,
    );
    /* not switched off: the next read is the next try */
    const waitMs = source?.switchedOff?.()?.retryInMs ?? 0;
    return Number.isFinite(waitMs) ? Math.ceil(waitMs) : null;
}

/** A next try as it was told, and what is left of it since. */
export class ToldTry {
    private readonly at: number | null;

    constructor(next: NextTry) {
        this.at = next === null ? null : monotonicMs() + next;
    }

    left(): NextTry {
        return this.at === null ? null : Math.max(0, Math.round(this.at - monotonicMs()));
    }

    /** Whether `next` is this try still, so nothing new is to be told. */
    isStill(next: NextTry): boolean {
        const left = this.left();
        if (left === null || next === null) return left === next;
        return Math.abs(left - next) <= SAME_TRY_MS;
    }
}
