import type { GameState, SessionEvent } from '@gameslate/sdk';
import { isTitle } from './player-store.js';
import {
    emitDiscreteEvents,
    noProgress,
    SampleGate,
    type CommittedProgress,
    type ObjectiveRules,
} from './views.js';

/* A title this many samples long was the title, not a one-sample flicker of the phase */
const CONFIRMED_TITLE_SAMPLES = 2;

/**
 * The player's progress as samples come (items held, objectives finished), confirmed by the
 * gate. A title-phase sample (`isTitle`: an attract demo) is never the player's progress
 * (SHELL-29): it moves nothing and announces nothing.
 */
export class PlayerProgress {
    private readonly gate = new SampleGate();
    private committed: CommittedProgress = noProgress();
    private titleSamples = 0;
    /* this game's last play sample (not the title's), admitted */
    private lastPlay: GameState | null = null;

    /** `next` as far as the gate confirms it, and whether it leaves the title for play and so
     * enters its place: always after a confirmed title or before any play this game (a new game
     * on the demo's level), and after a one-sample flicker only where the place changed. The gate
     * holds a sample after the title against the last play sample: the title's progress is no
     * read of the player's. */
    admit(prev: GameState | null, next: GameState): { sample: GameState; leftTitle: boolean } {
        if (prev === null) {
            this.titleSamples = 0;
            this.lastPlay = null;
        }
        const leftTitle =
            prev !== null && isTitle(prev) && !isTitle(next) && this.entersAfterTitle(next);
        this.titleSamples = isTitle(next) ? this.titleSamples + 1 : 0;
        const held = prev && isTitle(prev) ? this.lastPlay : prev;
        const sample = this.gate.admit(held, next);
        if (!isTitle(next)) this.lastPlay = sample;
        return { sample, leftTitle };
    }

    private entersAfterTitle(next: GameState): boolean {
        return (
            this.titleSamples >= CONFIRMED_TITLE_SAMPLES ||
            this.lastPlay === null ||
            this.lastPlay.locationId !== next.locationId
        );
    }

    /** The progress as of entering a place with the sample just admitted (`isNewGame`: none
     * before it). */
    enter(state: GameState, isNewGame: boolean, rules: ObjectiveRules): void {
        if (!isTitle(state)) {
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
        if (isTitle(sample.state)) return;
        this.committed = this.gate.settle(this.committed, sample.state, sample.rules);
        emitDiscreteEvents(this.committed, sample, emit);
    }
}
