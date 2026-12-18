import debug from 'debug';

const log = debug('gameslate:live');

/** Rejected messages tolerated before the page says it doesn't understand the PC (SHELL-20). */
export const REJECT_LIMIT = 3;

/** The message types a screen can't work without: one rejected is enough to say so (SHELL-20). */
const ESSENTIAL_TYPES: ReadonlySet<string> = new Set(['hello', 'state:full']);

/** What a rejected message is called in the log: its `type` when it has one, never its payload. */
export function typeOf(raw: unknown): string {
    if (typeof raw === 'object' && raw !== null && 'type' in raw && typeof raw.type === 'string') {
        return raw.type;
    }
    return 'unknown';
}

/**
 * Counts the live messages this page couldn't take and says so once it can't be trusted to show
 * the game (SHELL-19, SHELL-20). The daemon's messages are its own, so a rejected one means this
 * page is older than the daemon (or the daemon is broken): never expected, never silent.
 */
export function createRejectTracker(onIncompatible: () => void) {
    let count = 0;
    let said = false;
    const say = (): void => {
        if (said) return;
        said = true;
        onIncompatible();
    };
    return {
        /** A message that wasn't JSON, or that failed the schema (`path`: the first issue's). */
        reject(type: string | null, path: string): void {
            count += 1;
            log('dropped a live message: %s (%s), %d so far', type ?? 'not JSON', path, count);
            if (count >= REJECT_LIMIT || (type !== null && ESSENTIAL_TYPES.has(type))) say();
        },
        count: (): number => count,
    };
}

export type RejectTracker = ReturnType<typeof createRejectTracker>;
