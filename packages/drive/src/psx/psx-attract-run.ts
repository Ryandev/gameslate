import type { PsxAttractPlan, PsxSample, PsxWatch, SampleReason } from './psx-attract.js';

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
): Promise<Omit<PsxSample, 'frame' | 'reason' | 'runMs'> & { resumedAt: number }> {
    await pause(host);
    const { ram, watched } = host.frozen(() => ({
        ram: host.readRam(),
        watched: Object.fromEntries(watches.map(w => [w.spec, host.peek(w)])),
    }));
    const screen = await host.screenshot();
    if (!sameBytes(ram, host.readRam()))
        throw new Error("the RAM moved while RetroArch shot the screen: the two aren't one frame");
    const resumedAt = await resume(host, ram);
    return { ram, screen, watched, resumedAt };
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

/**
 * Runs the plan on a started game whose core runs at `fps`, from `startedAt` (the core's first
 * frame, by the host's clock); hands each sample to `file` as it is taken.
 */
export async function samplePsxAttract(
    plan: PsxAttractPlan,
    run: { host: PsxHost; fps: number; startedAt: number; file: (s: PsxSample) => void },
): Promise<number> {
    const { host, fps } = run;
    let ranMs = 0;
    let resumedAt = run.startedAt;
    let lastFrame = -1;
    let taken = 0;
    const everyLeft = [...plan.everyFrames];
    let watched = plan.watches.map(w => host.peek(w));
    for (;;) {
        host.checkAlive();
        const runMs = ranMs + host.now() - resumedAt;
        const frame = Math.floor((runMs * fps) / 1000);
        const now = plan.watches.map(w => host.peek(w));
        const changed = now.some((v, i) => v !== watched[i]);
        watched = now;
        const reason = dueReason(frame, everyLeft[0], plan, changed);
        if (reason !== null) {
            ranMs = runMs;
            /* two samples in one frame (a watch right after an --every) keep both */
            const named = Math.max(Math.min(frame, plan.frames), lastFrame + 1);
            const { resumedAt: at, ...sample } = await takeSample(host, plan.watches);
            resumedAt = at;
            run.file({ ...sample, frame: named, reason, runMs });
            lastFrame = named;
            taken++;
            while (everyLeft[0] !== undefined && everyLeft[0] <= named) everyLeft.shift();
            watched = plan.watches.map(w => host.peek(w));
        }
        if (frame >= plan.frames) return taken;
        await host.sleep(POLL_MS);
    }
}
