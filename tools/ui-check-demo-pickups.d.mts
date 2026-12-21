export interface Count {
    n: number;
    of: number;
}
export interface Counts {
    kills: Count;
    items: Count;
}
export interface Run {
    level: string | null;
    open: Set<string>;
    first: Counts | null;
    last: Counts | null;
}
export interface Seen {
    turned: string | null;
    massTurn: string | null;
    killsRose: string | null;
    itemsRose: string | null;
    killsOnly: string | null;
}
export function freshRun(level: string | null): Run;
export function notePins(run: Run, pins: { key: string; done: boolean }[], seen: Seen): void;
export function noteCounts(run: Run, counts: Counts, seen: Seen): void;
export function reelPickupsShown(
    page: unknown,
    expect: (ok: boolean, message: string) => void,
    dumpPage: (page: unknown, name: string) => Promise<void>,
): Promise<Seen>;
