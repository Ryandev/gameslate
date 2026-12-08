import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/*
 * A snapshot whose play didn't replay the movie exactly (the stick clamped, opposite C buttons
 * sent as neither) carries a marker, so every later use of it says so, not only the run that
 * made it. docs/emulator-driving.md has the why.
 */

/** How many frame numbers a note names */
export const FRAMES_NAMED = 5;
const INEXACT_FILE = 'inexact.json';
const FRAME_DIGITS = 6;

/** Where the snapshot of `frame` lives under a movie's snapshot root. */
export const frameDir = (root: string, frame: number) =>
    path.join(root, String(frame).padStart(FRAME_DIGITS, '0'));

const inexactSchema = z
    .object({
        clamped: z.number().int().nonnegative(),
        oppositeC: z.number().int().nonnegative(),
        firstFrames: z.array(z.number().int().nonnegative()).min(1).max(FRAMES_NAMED),
    })
    .strict()
    .refine(m => m.clamped + m.oppositeC > 0, 'an exact play has no marker');

/** How a snapshot's play, from power-on, differs from the movie: frames clamped or sent as neither. */
export type InexactPlay = z.infer<typeof inexactSchema>;

/** The marker of the snapshot in `dir`, null when its play replayed the movie exactly. */
export function readInexact(dir: string): InexactPlay | null {
    const file = path.join(dir, INEXACT_FILE);
    if (!fs.existsSync(file)) return null;
    let json: unknown;
    try {
        json = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (cause) {
        throw new Error(`${file} isn't JSON`, { cause });
    }
    const parsed = inexactSchema.safeParse(json);
    if (!parsed.success) throw new Error(`${file} is malformed: ${parsed.error.message}`);
    return parsed.data;
}

/**
 * Files beside the snapshot in `dir` how its play differs from the movie, carrying forward the
 * marker of the snapshot it resumed from (`prior`); an exact play leaves no marker.
 */
export function recordInexact(
    dir: string,
    prior: InexactPlay | null,
    clampedFrames: readonly number[],
    oppositeCFrames: readonly number[],
): InexactPlay | null {
    const file = path.join(dir, INEXACT_FILE);
    const clamped = (prior?.clamped ?? 0) + clampedFrames.length;
    const oppositeC = (prior?.oppositeC ?? 0) + oppositeCFrames.length;
    if (clamped === 0 && oppositeC === 0) {
        fs.rmSync(file, { force: true });
        return null;
    }
    const firstFrames = [
        ...new Set([...(prior?.firstFrames ?? []), ...clampedFrames, ...oppositeCFrames]),
    ]
        .sort((a, b) => a - b)
        .slice(0, FRAMES_NAMED);
    const marker = { clamped, oppositeC, firstFrames };
    fs.writeFileSync(file, `${JSON.stringify(marker)}\n`);
    return marker;
}

export function describeInexact(marker: InexactPlay, frame: number): string {
    const causes = [
        marker.clamped > 0 ? `${marker.clamped} frames had the stick clamped` : null,
        marker.oppositeC > 0 ? `${marker.oppositeC} held opposite C buttons sent as neither` : null,
    ].filter(cause => cause !== null);
    return `snapshot ${frame} doesn't replay the movie exactly: ${causes.join(', ')} (first at ${marker.firstFrames.join(', ')})`;
}

/** Logs the marker of the snapshot at `frame` in `dir`, if it has one, and returns it. */
export function logInexact(
    dir: string,
    frame: number,
    log: (line: string) => void,
): InexactPlay | null {
    const marker = readInexact(dir);
    if (marker) log(describeInexact(marker, frame));
    return marker;
}

/**
 * Files the marker of the snapshot a play to `play.to` is about to write, before its state, so a
 * run killed in between can't leave a lossy snapshot unmarked. A resumed play carries forward
 * (and logs) the marker of the snapshot it started from.
 */
export function finishPlay(
    snapshotDir: string,
    play: { from: number; to: number; resume: boolean },
    lossy: { clamped: readonly number[]; oppositeC: readonly number[] },
    log: (line: string) => void,
): InexactPlay | null {
    const prior = play.resume ? logInexact(frameDir(snapshotDir, play.from), play.from, log) : null;
    const dir = frameDir(snapshotDir, play.to);
    fs.mkdirSync(dir, { recursive: true });
    return recordInexact(dir, prior, lossy.clamped, lossy.oppositeC);
}
