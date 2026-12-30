import type { PsxAttractPlan, PsxSample, PsxWatch, SampleReason } from './psx-attract.js';
import { guard } from '@mabelguide/sdk';

/*
 * The sampling loop of a PlayStation attract run, over a running RetroArch given as a `PsxHost`
 * (psx-retroarch.ts; a fake in the tests). Each sample:
 *
 * 1. FRAMEADVANCE: RetroArch pauses (it always leaves the game paused, whether it was running or
 *    not), and the RAM is read until two reads agree, so the game has stopped;
 * 2. the emulator is frozen (SIGSTOP) while its 2 MB of RAM is read, then thawed;
 * 3. SCREENSHOT: RetroArch draws the paused frame; the RAM is read again and must not have
 *    moved, so the screen is that RAM's frame;
 * 4. PAUSE_TOGGLE: the game runs again, and the RAM must change to show it did.
 *
 * The clock that names samples counts only the time the game ran.
 */

/** What the loop needs from the emulator, all of it replaceable in tests. */
export interface PsxHost {
    /** milliseconds on the monotonic clock (`monotonicMs`): a wall clock's step skips frames */
    now(): number;
    sleep(ms: number): Promise<void>;
    /** a RetroArch network command (no answer) */
    command(text: string): Promise<void>;
    /** the console's 2 MB of RAM, as it is now */
    readRam(): Uint8Array;
    /** `read` with the emulator process stopped (SIGSTOP), resumed after */
    frozen<T>(read: () => T): T;
    /** a watched value, unsigned, in the console's byte order */
    peek(watch: PsxWatch): number;
    /** RetroArch's screenshot of the frame it shows, once written */
    screenshot(): Promise<Buffer>;
    /** throws when the emulator has gone (its own words, from its log) */
    checkAlive(): void;
}

/** How often the loop looks at the clock and the watched values. */
export const POLL_MS = 50;
/** How long reads are apart when checking the game stopped or runs again. */
const SETTLE_MS = 100;
const PAUSE_TRIES = 20;
const RESUME_TIMEOUT_MS = 3000;

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((byte, i) => byte === b[i]);

/* FRAMEADVANCE pauses RetroArch; two reads a moment apart agreeing say the game stopped */
async function pause(host: PsxHost): Promise<void> {
    await host.command('FRAMEADVANCE');
    let before = host.readRam();
    for (let i = 0; i < PAUSE_TRIES; i++) {
        await host.sleep(SETTLE_MS);
        const now = host.readRam();
        if (sameBytes(before, now)) return;
        before = now;
    }
    throw new Error(
        `RetroArch didn't pause: the RAM still changed ${(PAUSE_TRIES * SETTLE_MS) / 1000} s after FRAMEADVANCE`,
    );
}

/* PAUSE_TOGGLE runs the game again, from the time it was sent, which it returns */
async function resume(host: PsxHost, paused: Uint8Array): Promise<number> {
    const sentAt = host.now();
    await host.command('PAUSE_TOGGLE');
    const deadline = sentAt + RESUME_TIMEOUT_MS;
    while (host.now() < deadline) {
        await host.sleep(SETTLE_MS);
        if (!sameBytes(paused, host.readRam())) return sentAt;
    }
    /* a running PlayStation game changes its RAM every frame (its vsync handler, its stack) */
    throw new Error(
        `RetroArch didn't resume: the RAM didn't change in ${RESUME_TIMEOUT_MS / 1000} s after PAUSE_TOGGLE`,
    );
}

/** Pauses the game, reads its RAM and screen as one frame, and runs it again. */
async function takeSample(
    host: PsxHost,
    watches: readonly PsxWatch[],
): Promise<
    Omit<PsxSample, 'frame' | 'reason' | 'runMs'> & { resumedAt: number; values: number[] }
> {
    await pause(host);
    const { ram, read } = host.frozen(() => ({
        ram: host.readRam(),
        read: watches.map(w => ({ spec: w.spec, value: host.peek(w) })),
    }));
    const values = read.map(r => r.value);
    const watched = Object.fromEntries(read.map(r => [r.spec, r.value]));
    const screen = await host.screenshot();
    guard(
        sameBytes(ram, host.readRam()),
        "the RAM moved while RetroArch shot the screen: the two aren't one frame",
    );
    const resumedAt = await resume(host, ram);
    return { ram, screen, watched, values, resumedAt };
}

/** The reason to sample now, if any. */
function dueReason(
    frame: number,
    next: number | undefined,
    plan: PsxAttractPlan,
    watchedChanged: boolean,
): SampleReason | null {
    if (next !== undefined && frame >= next) return 'every';
    /* a watched run ends with a sample, as the N64's does: the last state the demos reached */
    if (frame >= plan.frames) return plan.watches.length > 0 ? 'end' : null;
    return watchedChanged ? 'watch' : null;
}

/** Watch samples in a row taken at the first poll after the last sample: past this, the watched
 * value is a clock (a vsync counter), not an event. */
const EVERY_POLL_LIMIT = 3;

/* the watches whose value moved since `before` */
const movedWatches = (
    watches: readonly PsxWatch[],
    before: readonly number[],
    now: readonly number[],
) => watches.filter((_, i) => now[i] !== before[i]).map(w => w.spec);

/* more than one --every frame due at one poll: the loop fell behind and would drop the rest */
function refuseSkippedFrames(due: readonly number[], frame: number): void {
    const late = due.filter(e => e <= frame);
    guard(
        late.length <= 1,
        `--every frames ${late.join(', ')} all came due by frame ${frame}: a sample takes longer than --every, so a longer --every is needed`,
    );
}

/** What the loop keeps between polls. */
interface LoopState {
    ranMs: number;
    resumedAt: number;
    lastFrame: number;
    taken: number;
    everyLeft: number[];
    /** the watched values the next poll compares with: the last sample's, or the first read */
    watched: number[];
    pollsSinceSample: number;
    watchesInARow: number;
}

/* a watch sample at the first poll after the last one, EVERY_POLL_LIMIT times running, is a timer */
function refuseTimerWatch(state: LoopState, reason: SampleReason, moved: readonly string[]): void {
    state.watchesInARow =
        reason === 'watch' && state.pollsSinceSample === 1 ? state.watchesInARow + 1 : 0;
    guard(
        !(state.watchesInARow >= EVERY_POLL_LIMIT),
        `--watch ${moved.join(', ')} changed at every poll (${EVERY_POLL_LIMIT} samples in a row): a timer, not an event: sample it with --every`,
    );
}

/**
 * Runs the plan on a started game whose core runs at `fps`, from `startedAt` (the core's first
 * frame, by the host's clock); hands each sample to `file` as it is taken.
 */
export async function samplePsxAttract(
    plan: PsxAttractPlan,
    run: { host: PsxHost; fps: number; startedAt: number; file: (s: PsxSample) => void },
): Promise<number> {
    const { host, fps } = run;
    const state: LoopState = {
        ranMs: 0,
        resumedAt: run.startedAt,
        lastFrame: -1,
        taken: 0,
        everyLeft: [...plan.everyFrames],
        watched: plan.watches.map(w => host.peek(w)),
        pollsSinceSample: 0,
        watchesInARow: 0,
    };
    for (;;) {
        host.checkAlive();
        state.pollsSinceSample++;
        const runMs = state.ranMs + host.now() - state.resumedAt;
        const frame = Math.floor((runMs * fps) / 1000);
        const now = plan.watches.map(w => host.peek(w));
        const moved = movedWatches(plan.watches, state.watched, now);
        state.watched = now;
        refuseSkippedFrames(state.everyLeft, frame);
        const reason = dueReason(frame, state.everyLeft[0], plan, moved.length > 0);
        if (reason !== null) {
            refuseTimerWatch(state, reason, moved);
            state.ranMs = runMs;
            /* two samples in one frame (a watch right after an --every) keep both */
            const named = Math.max(Math.min(frame, plan.frames), state.lastFrame + 1);
            const { resumedAt, values, ...sample } = await takeSample(host, plan.watches);
            state.resumedAt = resumedAt;
            run.file({ ...sample, frame: named, reason, runMs });
            state.lastFrame = named;
            state.taken++;
            state.pollsSinceSample = 0;
            while (state.everyLeft[0] !== undefined && state.everyLeft[0] <= named)
                state.everyLeft.shift();
            /* the values the sample froze, not a read after it ran again: a change in between
             * is still a change */
            state.watched = values;
        }
        if (frame >= plan.frames) return state.taken;
        await host.sleep(POLL_MS);
    }
}
