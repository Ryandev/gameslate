import { plainPluginText } from '@mabelguide/sdk';

/*
 * What the daemon is reading now (docs/specs/settings.md, SETTINGS-71): one record per game, made
 * by the reader that attached to it (a launch wrapper, the emulator reader, RetroArch's commands)
 * and dropped when it lets go. The core's own record: only the process's name comes from the game,
 * and it is cut and cleaned before it is kept (SETTINGS-84). Held in memory only, never written.
 */

export const HOW_READ = [
    'launch wrapper',
    "emulator's memory",
    "program's memory",
    "through RetroArch's network commands",
] as const;
export type HowRead = (typeof HOW_READ)[number];

export interface ReadingRecord {
    gameId: string;
    /** the program's name as the system sees it, cleaned; null when no process is known */
    program: string | null;
    pid: number | null;
    /** the build id the plugin's manifest matched */
    buildId: string | null;
    how: HowRead;
    /** wall clock, ms */
    since: number;
}

const PROGRAM_MAX = 64;

/** A process name as shown: plain text (control, bidirectional and zero-width marks dropped),
 * cut at 64 characters; null when nothing is left. */
export function shownProgramName(name: string): string | null {
    const plain = plainPluginText(name);
    return plain === null ? null : [...plain].slice(0, PROGRAM_MAX).join('').trim() || null;
}

export class ReadingNow {
    private readonly records = new Map<string, ReadingRecord>();

    constructor(
        private readonly now: () => number,
        /** a game is read no more: it stopped, its permission went, or another reader has it */
        private readonly ended: (gameId: string) => void = () => {},
    ) {}

    /** A reader attached to `gameId`. */
    begin(
        gameId: string,
        by: { program: string | null; pid: number | null; buildId: string | null; how: HowRead },
    ): void {
        const program = by.program === null ? null : shownProgramName(by.program);
        const kept = this.records.get(gameId);
        /* the same reader saying it again keeps its start */
        const since = kept && kept.pid === by.pid && kept.how === by.how ? kept.since : this.now();
        this.records.set(gameId, { gameId, ...by, program, since });
    }

    /** A launch wrapper opened a game (`bridge:reading`). */
    fromWrapper(msg: {
        gameId: string;
        program: string;
        pid: number;
        buildId: string | null;
    }): void {
        const { gameId, program, pid, buildId } = msg;
        this.begin(gameId, { program, pid, buildId, how: 'launch wrapper' });
    }

    end(gameId: string): void {
        this.records.delete(gameId);
        this.ended(gameId);
    }

    list(): ReadingRecord[] {
        return [...this.records.values()];
    }
}
