import { playReachedAfter, type GameState, type SessionEvent } from '@mabelguide/sdk';
import {
    emitDiscreteEvents,
    noProgress,
    SampleGate,
    type CommittedProgress,
    type ObjectiveRules,
} from '../pack/views.js';

/* Before play this many samples long was the title or the boot, not a one-sample flicker of the
 * phase in play */
const CONFIRMED_BEFORE_PLAY_SAMPLES = 2;

/**
 * The player's progress as samples come (items held, objectives finished), confirmed by the
 * gate. A run's samples are the player's only once it has reached play (`playReachedAfter`):
 * one before that (a boot screen, an intro movie, the title's attract demo, the file select) or
 * on the title moves nothing and announces nothing (SHELL-28, SHELL-29). A run is the samples of
 * one game from its first (`prev` null: it started, or the daemon attached) to its stopping.
 */
export class PlayerProgress {
    private readonly gate = new SampleGate();
    private committed: CommittedProgress = noProgress();
    private samplesBeforePlay = 0;
    private reached = false;
    /* this run's last play sample, admitted */
    private lastPlay: GameState | null = null;

    /** Whether the sample admitted last is the player's: its run had reached play. */
    get played(): boolean {
        return this.reached;
    }

    /** `next` as far as the gate confirms it, and whether it `enters` its place by reaching
     * play: always after confirmed time before play or before any play this run (a new game on
     * the demo's level, the first stage after the boot), and after a one-sample flicker only
     * where the place changed. The gate holds a sample after one before play against the last
     * play sample: progress read before play is no read of the player's. */
    admit(prev: GameState | null, next: GameState): { sample: GameState; enters: boolean } {
        if (prev === null) {
            this.samplesBeforePlay = 0;
            this.lastPlay = null;
        }
        const wasPlayed = prev !== null && this.reached;
        const played = playReachedAfter(wasPlayed, next.phase);
        const enters = prev !== null && !wasPlayed && played && this.entersOnPlay(next);
        this.samplesBeforePlay = played ? 0 : this.samplesBeforePlay + 1;
        const held = prev !== null && !wasPlayed ? this.lastPlay : prev;
        const sample = this.gate.admit(held, next);
        this.reached = played;
        if (played) this.lastPlay = sample;
        return { sample, enters };
    }

    private entersOnPlay(next: GameState): boolean {
        return (
            this.samplesBeforePlay >= CONFIRMED_BEFORE_PLAY_SAMPLES ||
            this.lastPlay === null ||
            this.lastPlay.locationId !== next.locationId
        );
    }

    /** The progress as of entering a place with the sample just admitted (`isNewGame`: none
     * before it). */
    enter(state: GameState, isNewGame: boolean, rules: ObjectiveRules): void {
        if (this.reached) {
            this.committed = this.gate.enter(state, isNewGame ? undefined : this.committed, rules);
        } else if (isNewGame) {
            this.committed = noProgress();
            this.gate.forgetEntry();
        }
    }

    /** Announces the items gained and objectives finished since the last sample. */
    settle(
        sample: { gameId: string; state: GameState; now: number; rules: ObjectiveRules },
        emit: (event: SessionEvent) => void,
    ): void {
        if (!this.reached) return;
        this.committed = this.gate.settle(this.committed, sample.state, sample.rules);
        emitDiscreteEvents(this.committed, sample, emit);
    }
}
