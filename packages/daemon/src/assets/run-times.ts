import fs from 'node:fs';
import path from 'node:path';
import { monotonicMs, wallClockMs } from '@mabelguide/sources';
import { z } from 'zod';
import { replaceFile } from '../config/replace-file.js';

/*
 * What a finished build run keeps of its own waiting (MAP-653): when it began, how long until its
 * first place landed and until the player's own did, and how many builders worked. A file of its
 * own, never a key of `.last-build.json`, which an older Mabel reads strictly (MAP-654). Never sent
 * to a device: `/local-assets/` refuses a dot-named file (MAP-656).
 */

const TIMES_FILE = '.last-run-times.json';

const RunTimesSchema = z.object({
    schemaVersion: z.literal(1),
    began: z.string().datetime(),
    /** ms from the start to the first part that stored a place; null when none did */
    firstPlaceAfterMs: z.number().nonnegative().nullable(),
    /** ms from the start to the part that stored the player's place; null: no game ran, or it was not built here */
    ownPlaceAfterMs: z.number().nonnegative().nullable(),
    builders: z.number().int().nonnegative(),
});
export type RunTimes = z.infer<typeof RunTimesSchema>;

/** Watches one run: `landed` for each part stored, `entered` when the player moves. */
export class RunClock {
    private readonly beganAtMs = wallClockMs();
    private readonly beganOn: number;
    private firstPlaceAfterMs: number | null = null;
    private ownPlaceAfterMs: number | null = null;
    private builders = 0;

    constructor(
        private readonly now: () => number = monotonicMs,
        private place: string | null = null,
    ) {
        this.beganOn = now();
    }

    enter(place: string | null): void {
        this.place = place;
    }

    workers(count: number): void {
        this.builders = count;
    }

    landed(locations: readonly string[]): void {
        if (locations.length === 0) return;
        const after = this.now() - this.beganOn;
        this.firstPlaceAfterMs ??= after;
        if (this.place !== null && locations.includes(this.place)) this.ownPlaceAfterMs ??= after;
    }

    times(): RunTimes {
        return {
            schemaVersion: 1,
            began: new Date(this.beganAtMs).toISOString(),
            firstPlaceAfterMs: this.firstPlaceAfterMs,
            ownPlaceAfterMs: this.ownPlaceAfterMs,
            builders: this.builders,
        };
    }
}

/** What a write leans on; a test fails it midway. */
export interface RunTimesIo {
    writeFile?: (file: string, text: string) => void;
}

/* Written beside the file and renamed over it, as the stamps are: a write that fails midway leaves
 * the earlier file whole, and a reader never sees half of one. */
export function writeRunTimes(outDir: string, times: RunTimes, io: RunTimesIo = {}): void {
    const writeFile = io.writeFile ?? ((file, text) => fs.writeFileSync(file, text));
    const file = path.join(outDir, TIMES_FILE);
    const temp = `${file}.tmp`;
    fs.mkdirSync(outDir, { recursive: true });
    try {
        writeFile(temp, `${JSON.stringify(times, null, 2)}\n`);
        replaceFile(temp, file);
    } catch (error) {
        try {
            fs.rmSync(temp, { force: true });
        } catch {
            /* Recovered: a temp file that cannot be removed is overwritten by the next write */
        }
        throw error;
    }
}

/** Takes the earlier run's times away as a run that builds begins. A file that cannot be taken
 * away is left: the run's own write then replaces it, or fails without deciding the outcome. */
export function removeRunTimes(outDir: string): void {
    try {
        fs.rmSync(path.join(outDir, TIMES_FILE), { force: true });
    } catch {
        /* Recovered: the write at the run's end replaces it, or is skipped without failing the run */
    }
}

/** The last run's times, or null when none is kept; a file that does not parse throws. */
export function readRunTimes(outDir: string): RunTimes | null {
    const file = path.join(outDir, TIMES_FILE);
    if (!fs.existsSync(file)) return null;
    return RunTimesSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}

/* A run with parts to build replaces the times, so the earlier run's go now; returns how many are stale. */
export function dropEarlierTimes(outDir: string, staleParts: number): number {
    if (staleParts > 0) removeRunTimes(outDir);
    return staleParts;
}
