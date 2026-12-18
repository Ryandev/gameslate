import { ServerWsMessageSchema } from '@gameslate/sdk';
import debug from 'debug';

const defaultLog = debug('gameslate:live');

/** Rejected messages tolerated before the page says it doesn't understand the PC (SHELL-20). */
export const REJECT_LIMIT = 3;

/**
 * The message types this page knows. A rejected message of any of them, bar the two that heal
 * themselves, leaves the screen wrong with nothing to correct it (the daemon sends each only when
 * something changes), so one is enough to say so (SHELL-20).
 */
const KNOWN_TYPES: ReadonlySet<string> = new Set(
    ServerWsMessageSchema.options.map(option => option.shape.type.value),
);

/** Rejects that fix themselves: a patch gap resyncs through `baseSeq`, a heartbeat comes again. */
const SELF_HEALING_TYPES: ReadonlySet<string> = new Set(['state:patch', 'heartbeat']);

function toleratedOnce(type: string | null): boolean {
    return type === null || !KNOWN_TYPES.has(type) || SELF_HEALING_TYPES.has(type);
}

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
export function createRejectTracker(
    onIncompatible: () => void,
    log: (...args: unknown[]) => void = defaultLog,
) {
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
            if (count >= REJECT_LIMIT || !toleratedOnce(type)) say();
        },
        count: (): number => count,
    };
}

export type RejectTracker = ReturnType<typeof createRejectTracker>;
