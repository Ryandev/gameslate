/*
 * A sliding-window byte budget: at most `limitBytes` in any `windowMs`, so "64 MB a second" holds
 * across any second, not just within fixed ones (two fixed windows let twice the budget through
 * either side of their boundary). Reads in the same millisecond share an entry, so the window
 * holds at most `windowMs` entries however many reads a poll makes.
 */
export class ReadBudget {
    private readonly entries: { atMs: number; bytes: number }[] = [];
    private total = 0;

    constructor(
        readonly limitBytes: number,
        readonly windowMs: number,
    ) {}

    /** Counts a read at `nowMs`; the window's total with it when that's over the limit (the read
     * isn't counted then), else null. */
    spend(nowMs: number, bytes: number): number | null {
        for (
            let first = this.entries[0];
            first && first.atMs <= nowMs - this.windowMs;
            first = this.entries[0]
        ) {
            this.entries.shift();
            this.total -= first.bytes;
        }
        const withRead = this.total + bytes;
        if (withRead > this.limitBytes) return withRead;
        this.total = withRead;
        const last = this.entries[this.entries.length - 1];
        if (last?.atMs === nowMs) last.bytes += bytes;
        else this.entries.push({ atMs: nowMs, bytes });
        return null;
    }
}
