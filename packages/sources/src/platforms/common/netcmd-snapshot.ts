import {
    NETCMD_READ_MAX_BYTES,
    NetcmdUnansweredError,
    type NetcmdRam,
    type NetcmdRead,
    type NetcmdTry,
} from './netcmd-link.js';

/*
 * A frozen copy of the parts of a console's RAM a plugin reads, fetched over RetroArch's network
 * commands before each poll so the plugin's synchronous reads work unchanged (NETCMD-07). The whole
 * RAM doesn't fit one frame (docs/specs/netcmd.md), so it holds what the plugin read in its last
 * polls, fetched in one burst bracketed by the plugin's first read (NETCMD-06).
 */

/** How many polls a read stays in the fetched set after the plugin last made it. */
export const READ_SET_POLLS = 25;
/* reads this close together are fetched as one */
const MERGE_GAP_BYTES = 64;

/** A range of RAM: `offset` bytes in, `length` long. */
export type RamRange = NetcmdRead;

/** Ranges sorted, those within MERGE_GAP_BYTES of each other joined, and cut into reads of at
 * most NETCMD_READ_MAX_BYTES. */
export function mergeRanges(
    ranges: readonly RamRange[],
    seams: readonly number[] = [],
): RamRange[] {
    const sorted = [...ranges].sort((a, b) => a.offset - b.offset);
    const joined: Array<{ start: number; end: number }> = [];
    for (const r of sorted) {
        const last = joined[joined.length - 1];
        if (last && r.offset <= last.end + MERGE_GAP_BYTES) {
            last.end = Math.max(last.end, r.offset + r.length);
        } else {
            joined.push({ start: r.offset, end: r.offset + r.length });
        }
    }
    return joined.flatMap(({ start, end }) => {
        const out: RamRange[] = [];
        for (let at = start; at < end;) {
            const seam = seams.find(s => at < s && s < end) ?? end;
            const length = Math.min(NETCMD_READ_MAX_BYTES, seam - at);
            out.push({ offset: at, length });
            at += length;
        }
        return out;
    });
}

/** What a fetch got: one frame's copy, a copy whose bracket moved (`torn`), or RAM that no
 * longer holds the game (`gone`: its mark changed, or the core has no memory there now). */
export type FetchResult = 'one-frame' | 'torn' | 'gone';

/** What a poll's reads found: all in the copy, or some missing (its result is thrown away). */
export type PollResult = 'complete' | 'missed';

/** Bytes of the game's own code at their place in RAM: one is there while the game runs, and
 * it is read in every burst (NETCMD-10). */
export interface RamMark {
    readonly offset: number;
    readonly bytes: Uint8Array;
}

/** How many times a burst whose reply was lost is sent again, whole, on a new socket. */
export const NETCMD_BURST_TRIES = 3;

export class NetcmdSnapshot {
    private copy = new Uint8Array(0);
    /* the ranges the copy holds, sorted and disjoint */
    private held: RamRange[] = [];
    /* each recent poll's reads, newest last */
    private readonly history: RamRange[][] = [];
    private reads: RamRange[] | null = null;
    private missed = false;
    /* the last try's socket, closed only once the next is bound, so the next can't take its
     * port (NETCMD-06) */
    private previous: NetcmdTry | null = null;

    constructor(
        readonly ram: NetcmdRam,
        private readonly mark: RamMark,
    ) {}

    /**
     * Fetches, in one burst, the ranges the plugin read in its recent polls, the game's mark,
     * and its last poll's first read before and after them all: a burst sent at once is answered
     * in one go, and the copy is `torn` when the bracket's two reads differ (NETCMD-06). A lost
     * reply sends the whole burst again, on a new socket. The first fetch of a session has no
     * reads to go on, so it holds only the mark and the first poll learns the rest.
     */
    async fetch(open: () => Promise<NetcmdTry>): Promise<FetchResult> {
        const chunks = mergeRanges(this.history.flat(), this.ram.seams);
        const bracket = this.bracket();
        const markRead = { offset: this.mark.offset, length: this.mark.bytes.length };
        const reads = bracket ? [bracket, markRead, ...chunks, bracket] : [markRead, ...chunks];
        const replies = await this.burst(open, reads);
        const bytes: Uint8Array[] = [];
        for (const reply of replies) {
            if (reply.kind !== 'bytes') return 'gone';
            bytes.push(reply.bytes);
        }
        const at = (i: number): Uint8Array => bytes[i] ?? new Uint8Array(0);
        if (!sameBytes(at(bracket ? 1 : 0), this.mark.bytes)) return 'gone';
        if (bracket && !sameBytes(at(0), at(reads.length - 1))) return 'torn';
        const copy = new Uint8Array(this.ram.bytes);
        reads.forEach((r, i) => copy.set(at(i), r.offset));
        this.copy = copy;
        this.held = mergeHeld(reads);
        return 'one-frame';
    }

    /** Closes the socket the last fetch kept open. */
    close(): void {
        this.previous?.close();
        this.previous = null;
    }

    private async burst(open: () => Promise<NetcmdTry>, reads: readonly RamRange[]) {
        for (let attempt = 1; ; attempt++) {
            const link = await open();
            this.previous?.close();
            this.previous = link;
            try {
                return await link.burst(this.ram, reads);
            } catch (e) {
                if (!(e instanceof NetcmdUnansweredError) || attempt >= NETCMD_BURST_TRIES) throw e;
            }
        }
    }

    /** Starts recording a poll's reads. */
    beginPoll(): void {
        this.reads = [];
        this.missed = false;
    }

    /** Ends the poll: its reads, missed ones too, join the recent set; `missed` when any wasn't
     * in the copy. */
    endPoll(): PollResult {
        const reads = this.reads ?? [];
        this.reads = null;
        this.history.push(reads);
        if (this.history.length > READ_SET_POLLS) this.history.shift();
        return this.missed ? 'missed' : 'complete';
    }

    /** `length` bytes `offset` into RAM from the copy, or null when the copy doesn't hold them
     * (the poll is then `missed`, and the next fetch holds them). */
    read(offset: number, length: number): Uint8Array | null {
        if (offset < 0 || length < 0 || offset + length > this.ram.bytes) return null;
        if (length === 0) return new Uint8Array(0);
        this.reads?.push({ offset, length });
        if (!this.holds(offset, length)) {
            this.missed = true;
            return null;
        }
        return this.copy.slice(offset, offset + length);
    }

    private holds(offset: number, length: number): boolean {
        return this.held.some(r => r.offset <= offset && offset + length <= r.offset + r.length);
    }

    /* the last poll's first read (a pack sampled through seqlockSample reads its frame counter
     * first), cut at the first seam it crosses */
    private bracket(): RamRange | null {
        const last = this.history[this.history.length - 1];
        const first = last?.[0];
        if (!first) return null;
        const end = Math.min(first.offset + first.length, first.offset + NETCMD_READ_MAX_BYTES);
        const seam = this.ram.seams?.find(at => first.offset < at && at < end) ?? end;
        return { offset: first.offset, length: seam - first.offset };
    }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && a.every((v, i) => v === b[i]);
}

/* the held ranges joined where they touch, so a read across two fetched reads is held */
function mergeHeld(ranges: readonly RamRange[]): RamRange[] {
    const sorted = [...ranges].sort((a, b) => a.offset - b.offset);
    const out: Array<{ offset: number; length: number }> = [];
    for (const r of sorted) {
        const last = out[out.length - 1];
        if (last && r.offset <= last.offset + last.length) {
            last.length = Math.max(last.length, r.offset + r.length - last.offset);
        } else {
            out.push({ offset: r.offset, length: r.length });
        }
    }
    return out;
}
