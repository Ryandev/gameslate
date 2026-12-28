import { singleFlight } from './singleFlight.js';

/**
 * The page's one poller (SETTINGS-647). Every reader of the PC (the plugins, the permissions) is a
 * `PolledRead`; a hook subscribes to it with the period it wants, and one loop for the whole page
 * asks each read that has a subscriber once, then waits the shortest period any subscriber wants
 * after the answers. Hooks mounted out of step never add a clock of their own: a hook that mounts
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
}

/** What the loop needs of a read: ask it once, and the shortest period of its subscribers. */
interface Entry {
    ask: () => Promise<void>;
    shortest: () => number;
}

const entries = new Set<Entry>();
let timer: number | undefined;
let dueAt = Infinity;
let inFlight = false;

const nextPeriod = (): number => Math.min(...[...entries].map(e => e.shortest()));

function wait(): void {
    window.clearTimeout(timer);
    const period = nextPeriod();
    dueAt = Date.now() + period;
    timer = window.setTimeout(cycle, period);
}

function cycle(): void {
    inFlight = true;
    dueAt = Infinity;
    /* each ask answers its own failure to its subscribers, so nothing is left to handle here */
    void Promise.all([...entries].map(e => e.ask())).then(() => {
        inFlight = false;
        if (entries.size > 0) wait();
    });
}

/* a read gets its first subscriber: asked now, in step with the loop if one is going */
function join(entry: Entry): void {
    entries.add(entry);
    if (inFlight) {
        /* answers its own failure, as in cycle */
        void entry.ask();
    } else if (dueAt === Infinity) {
        cycle();
    } else shorten();
}

/* a reader that wants a shorter period than the wait going shortens the wait, never lengthens it */
function shorten(): void {
    if (!inFlight && entries.size > 0 && Date.now() + nextPeriod() < dueAt) wait();
}

function leave(entry: Entry): void {
    entries.delete(entry);
    if (entries.size === 0) {
        window.clearTimeout(timer);
        dueAt = Infinity;
    }
}

/** A read of the PC that the page polls once, whoever is subscribed. */
export function polledRead<T>(read: () => Promise<T>): PolledRead<T> {
    const flight = singleFlight(read);
    const subscribers = new Set<Subscriber<T>>();
    let held: Answer<T> | null = null;
    const ask = async (): Promise<void> => {
        const began = stamp();
        try {
            held = { ok: true, value: await flight.join(), began };
        } catch (error) {
            /* Reported: the failure goes to every subscriber as the answer (their error line) */
            held = { ok: false, error, began };
        }
        const answer = held;
        for (const s of [...subscribers]) s.deliver(answer);
    };
    const entry: Entry = {
        ask,
        shortest: () => Math.min(...[...subscribers].map(s => s.period())),
    };
    const subscribe: PolledRead<T>['subscribe'] = (period, deliver) => {
        const sub = { period, deliver };
        const first = subscribers.size === 0;
        subscribers.add(sub);
        if (first) join(entry);
        else {
            if (held !== null) deliver(held);
            shorten();
        }
        return () => {
            subscribers.delete(sub);
            if (subscribers.size === 0) leave(entry);
        };
    };
    return { join: flight.join, fresh: flight.fresh, subscribe };
}
