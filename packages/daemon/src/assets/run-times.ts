import fs from 'node:fs';
import path from 'node:path';
import { monotonicMs, wallClockMs } from '@mabelguide/sources';
import { z } from 'zod';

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

export function writeRunTimes(outDir: string, times: RunTimes): void {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, TIMES_FILE), `${JSON.stringify(times, null, 2)}\n`);
}

/** The last run's times, or null when none is kept; a file that does not parse throws. */
export function readRunTimes(outDir: string): RunTimes | null {
    const file = path.join(outDir, TIMES_FILE);
    if (!fs.existsSync(file)) return null;
    return RunTimesSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}
