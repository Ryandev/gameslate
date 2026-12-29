import { singleFlight } from './singleFlight.js';

/**
 * The page's one poller (SETTINGS-647). Every reader of the PC (the plugins, the permissions) is a
 * `PolledRead`; a hook subscribes to it with the period it wants, and one loop for the whole page
 * asks each read that has a subscriber once, each again after the shortest period its own subscribers
 * want, and never a read that is still going. Hooks mounted out of step never add a clock of their own: a hook that mounts
 * is handed the answer already held, and the loop goes on as it was.
 */

/** What a poll got: the PC's answer, or why it had none. `began` is a `stamp()` taken before the
 * request was made, to tell an answer from before a change from one after it. */
export type Answer<T> =
    { ok: true; value: T; began: number } | { ok: false; error: unknown; began: number };

let clock = 0;
/** A number that only grows: one taken before something and one taken after tell which came first. */
export const stamp = (): number => (clock += 1);

interface Subscriber<T> {
    period: () => number;
    deliver: (answer: Answer<T>) => void;
}

export interface PolledRead<T> {
    /** the read going, or a new one (a poll) */
    join: () => Promise<T>;
    /** a read after a change: one that begins after it (see `singleFlight`) */
    fresh: () => Promise<T>;
    /** takes part in the page's poll; the answer held, if any, is delivered at once. Returns what
     * ends it. */
    subscribe: (period: () => number, deliver: (answer: Answer<T>) => void) => () => void;
    /** the PC was changed (a change begun or answered), whether or not anyone is reading: the
     * answer held and any read going are from before it, and are never given to a reader */
    changed: () => void;
}

/** What the poller keeps of a read that has subscribers: when it is next due, on its own period. */
interface Entry {
    ask: () => Promise<void>;
    /** the shortest period any of its subscribers wants */
    period: () => number;
    timer: number | undefined;
    going: boolean;
}

/* Each read is due one period of its own after its last answer, and is never asked while its last
 * ask is going: a slow answer delays only its own next ask (SETTINGS-640, SETTINGS-647). */
const entries = new Set<Entry>();

function due(entry: Entry, inMs: number): void {
    window.clearTimeout(entry.timer);
    entry.timer = window.setTimeout(() => start(entry), inMs);
}

function start(entry: Entry): void {
    if (entry.going || !entries.has(entry)) return;
    entry.going = true;
    /* the ask answers its own failure to its subscribers, so nothing is left to handle here */
    void entry.ask().then(() => {
        entry.going = false;
        if (entries.has(entry)) due(entry, entry.period());
    });
}

function leave(entry: Entry): void {
    entries.delete(entry);
    window.clearTimeout(entry.timer);
}

/** A read of the PC that the page polls once, whoever is subscribed. */
export function polledRead<T>(read: () => Promise<T>): PolledRead<T> {
    const flight = singleFlight(read);
    const subscribers = new Set<Subscriber<T>>();
    let held: Answer<T> | null = null;
    let answeredAt = Date.now();
    /* when the PC last changed (a `stamp`), and the `began` of the answer held */
    let changedAt = 0;
    let heldBegan = 0;
    const keep = (answer: Answer<T>): void => {
        /* with nobody reading there is nothing to hold it for (the next page starts from nothing) */
        held = subscribers.size > 0 ? answer : null;
        heldBegan = answer.began;
        answeredAt = Date.now();
        for (const s of [...subscribers]) s.deliver(answer);
    };
    /* A read that began before the last change may hold what the PC held before it, and the one
     * going may be such a read: after a change the ask waits for it and reads once more, and a
     * read that was going when a change was made is never the answer (SETTINGS-681). */
    const ask = async (): Promise<void> => {
        for (;;) {
            const began = stamp();
            try {
                const value = await (changedAt > heldBegan ? flight.fresh() : flight.join());
                if (changedAt > began && subscribers.size > 0) continue;
                keep({ ok: true, value, began });
            } catch (error) {
                /* Reported: the failure goes to every subscriber as the answer (their error line) */
                keep({ ok: false, error, began });
            }
            return;
        }
    };
    const entry: Entry = {
        ask,
        period: () => Math.min(...[...subscribers].map(s => s.period())),
        timer: undefined,
        going: false,
    };
    /* a read after a change is the answer held too, and the next poll is one period after it */
    const fresh = async (): Promise<T> => {
        const began = stamp();
        const value = await flight.fresh();
        /* a read that began before the last change is from before it: given back to the caller, never held */
        if (subscribers.size > 0 && changedAt < began) {
            keep({ ok: true, value, began });
            if (!entry.going) due(entry, entry.period());
        }
        return value;
    };
    const subscribe: PolledRead<T>['subscribe'] = (period, deliver) => {
        const sub = { period, deliver };
        const first = subscribers.size === 0;
        subscribers.add(sub);
        if (first) {
            entries.add(entry);
            start(entry);
        } else {
            if (held !== null) deliver(held);
            /* a shorter period than the one the wait was set for shortens it, never lengthens it */
            if (!entry.going) due(entry, Math.max(0, answeredAt + entry.period() - Date.now()));
        }
        return () => {
            subscribers.delete(sub);
            if (subscribers.size === 0) {
                leave(entry);
                /* nobody is reading: the next page to read starts from nothing, not from this answer */
                held = null;
            }
        };
    };
    const changed = (): void => {
        changedAt = stamp();
        held = null;
    };
    return { join: flight.join, fresh, subscribe, changed };
}
