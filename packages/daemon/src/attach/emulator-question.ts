import type { ConsentDesk } from './consent-desk.js';
import type { RunIdentity } from './consent-view.js';

/*
 * The first-time question as the two emulator readers ask it (docs/specs/settings.md,
 * SETTINGS-120): the emulator's memory on Windows (process-attach.ts) and RetroArch's network
 * commands (netcmd-attach.ts). The build is the disc's, known from the disc file alone, so the
 * question is put before anything of the emulator is opened or asked for. Same desk, same
 * answers file as every other reader's.
 */

export type EmulatorDesk = Pick<
    ConsentDesk,
    'standing' | 'notReadLine' | 'fromEmulator' | 'mayReadRun' | 'runEnded' | 'handedOver'
>;

const sameIdentity = (a: RunIdentity, b: RunIdentity): boolean =>
    a.gameId === b.gameId &&
    a.pid === b.pid &&
    a.buildId === b.buildId &&
    a.startTime === b.startTime;

export class EmulatorQuestion {
    /* the one run the desk was last told of: one question at a time, however many emulators run */
    private told: RunIdentity | null = null;

    constructor(
        private readonly desk: EmulatorDesk,
        /** why a file every reader depends on can't be used, or null: the gate's own answer, which
         * reads one more file than the desk does (the agreed folders, SETTINGS-367). While there is
         * a reason nothing is asked, since no answer could be acted on */
        private readonly problem: () => string | null,
    ) {}

    /** The run the desk was last told of, or null. */
    get about(): RunIdentity | null {
        return this.told;
    }

    /** Whether the answers kept let this build be looked for in an emulator's memory. Until this
     * is true the reader opens nothing: it only asks (`ask`). */
    mayLook(gameId: string, buildId: string): boolean {
        return this.problem() === null && this.desk.standing(gameId, buildId).kind === 'read';
    }

    /** What the screens say of a game whose emulator runs and whose run was put to the desk
     * (SETTINGS-75, 78), or null: blocked with its Allow kept, the desk's own line says it
     * (SETTINGS-117). */
    notReadAsked(gameId: string, buildId: string): string | null {
        const why = this.blockedBy(gameId, buildId);
        return why === 'blocked-though-allowed' ? null : this.lineOf(gameId, why);
    }

    /** The same with no run put to the desk (which program it is isn't known), so the desk says
     * nothing of it. */
    notReadUnasked(gameId: string, buildId: string): string | null {
        return this.lineOf(gameId, this.blockedBy(gameId, buildId));
    }

    private blockedBy(gameId: string, buildId: string) {
        const problem = this.problem();
        if (problem !== null) return { problem };
        const standing = this.desk.standing(gameId, buildId);
        if (standing.kind !== 'refused') return null;
        const { reason } = standing;
        return reason === 'blocked' || reason === 'blocked-though-allowed' ? reason : null;
    }

    private lineOf(gameId: string, why: ReturnType<EmulatorQuestion['blockedBy']>): string | null {
        if (why === null) return null;
        return this.desk.notReadLine(gameId, typeof why === 'string' ? null : why.problem);
    }

    /** Puts the run to the desk, which asks, or says why it isn't read (Never). */
    ask(run: RunIdentity, program: string): void {
        if (this.problem() !== null) return this.ended();
        if (this.told && !sameIdentity(this.told, run)) this.ended();
        this.told = run;
        const { gameId, pid, buildId, startTime, path, via } = run;
        this.desk.fromEmulator({ gameId, program, pid, buildId, run: { startTime, path, via } });
    }

    /** The game was found in the allowed emulator: whether exactly this run may be read. */
    mayRead(run: RunIdentity, program: string): boolean {
        this.ask(run, program);
        return this.desk.mayReadRun(run);
    }

    /** The emulator left, or the disc is another's: the question goes with it. */
    ended(): void {
        const { told } = this;
        this.told = null;
        if (told) this.desk.runEnded(told);
    }

    /** A launch wrapper has the game now: the question is its own from here, and the screens
     * aren't told a game stopped (NETCMD-15). */
    handedOver(): void {
        const { told } = this;
        this.told = null;
        if (told) this.desk.handedOver(told);
    }
}
