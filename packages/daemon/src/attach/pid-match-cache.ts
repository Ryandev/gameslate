import type { PinnedSource } from '../config/build-pins.js';
import type { PidMatch } from './process-match.js';
import { isUnreadableProgram } from './unreadable-programs.js';

/** What tells one run of a program from another: its start time (a reused id starts later) and the
 * file it runs (an exec keeps both the id and the start time). */
export interface PidIdentity {
    startTime: string;
    exePath: string;
}

/** Which list of sources a program is asked about: the switched-on ones, or the blocked ones. */
export type PidScope = 'live' | 'blocked';

interface Remembered {
    sources: readonly PinnedSource[];
    /* pid → the identity it was found to be nothing under */
    nothing: Map<number, string>;
}

const identityKey = ({ startTime, exePath }: PidIdentity): string => `${startTime}\0${exePath}`;

const isNothing = (found: PidMatch): boolean =>
    found.kind === 'matched' && Object.keys(found.match).length === 0;

/**
 * The look for a running game asks each program once (OSPROC-18, #1629). It remembers only that a
 * program was nothing: no game, no notice, not refused. What it holds is what the look already
 * read (a pid, a start time, a program's path); it reads nothing new, and what it remembers ends
 * with the program (`keepOnly`) or with a change of sources.
 */
export class PidMatchCache {
    private readonly scopes = new Map<PidScope, Remembered>();

    constructor(
        private readonly ask: {
            /** the full, costly look at one program */
            match(pid: number, sources: readonly PinnedSource[]): PidMatch;
            /** the two cheap reads that tell runs apart; null when either can't be read */
            identity(pid: number): PidIdentity | null;
            /** whether the look reads this program's memory map (`mayMapWindowsImages`): what it finds there
             * changes while the program runs, so such a program is never remembered (OSPROC-21) */
            mayMapImages(pid: number, exePath: string): boolean;
        },
    ) {}

    matchFor(scope: PidScope, pid: number, sources: readonly PinnedSource[]): PidMatch {
        const identity = this.ask.identity(pid);
        if (identity === null) return this.ask.match(pid, sources);
        const remembered = this.rememberedFor(scope, sources);
        const key = identityKey(identity);
        if (remembered.nothing.get(pid) === key) return { kind: 'matched', match: {} };
        const found = this.ask.match(pid, sources);
        /* Wine's own programs gain their game's PE after they start, and an emulator's game loads
         * later: their answer changes while they run (OSPROC-21) */
        if (
            isNothing(found) &&
            !isUnreadableProgram(identity.exePath) &&
            !this.ask.mayMapImages(pid, identity.exePath)
        ) {
            remembered.nothing.set(pid, key);
        } else {
            remembered.nothing.delete(pid);
        }
        return found;
    }

    /** Lets go of every program the process table no longer lists (OSPROC-20). */
    keepOnly(listed: ReadonlySet<number>): void {
        for (const { nothing } of this.scopes.values()) {
            for (const pid of nothing.keys()) if (!listed.has(pid)) nothing.delete(pid);
        }
    }

    /** How many programs are remembered, for the tests' growth check. */
    size(): number {
        let total = 0;
        for (const { nothing } of this.scopes.values()) total += nothing.size;
        return total;
    }

    /* a new list of sources (the cog's switch, a block) asks everyone again */
    private rememberedFor(scope: PidScope, sources: readonly PinnedSource[]): Remembered {
        const held = this.scopes.get(scope);
        if (held?.sources === sources) return held;
        const fresh = { sources, nothing: new Map<number, string>() };
        this.scopes.set(scope, fresh);
        return fresh;
    }
}
