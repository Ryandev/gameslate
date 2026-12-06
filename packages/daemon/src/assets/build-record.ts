import fs from 'node:fs';
import path from 'node:path';
import type { MapsBuilt } from '@gameslate/sdk';
import { z } from 'zod';

/*
 * When a game's maps were last built whole: written after every run, but the time moves only for
 * a run that finished with nothing failed (manifest.json is rewritten by every run, cancelled and
 * failed ones too, so its own time says nothing). Kept next to the outputs, so deleting the folder
 * forgets it too.
 */

const RECORD_FILE = '.last-build.json';
const BuildRecordSchema = z.object({
    schemaVersion: z.literal(1),
    /** the last run that built or kept every asset; null when none has */
    builtAt: z.string().datetime().nullable(),
});

const isMissing = (e: unknown) => e instanceof Error && 'code' in e && e.code === 'ENOENT';

/** A file's text, or null when it doesn't exist; any other failure (an unreadable folder, a file
 * where the folder should be) throws. */
function readIfThere(file: string): string | null {
    try {
        return fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (isMissing(e)) return null;
        throw e;
    }
}

/** null when absent (before a first run, or a build from before this was recorded) */
function readRecord(outDir: string): z.infer<typeof BuildRecordSchema> | null {
    const text = readIfThere(path.join(outDir, RECORD_FILE));
    return text === null ? null : BuildRecordSchema.parse(JSON.parse(text));
}

/** Records a run's outcome. A run that built nothing new keeps the earlier time, if any: the maps
 * are those built then. */
export function recordRun(
    outDir: string,
    run: { outcome: 'done' | 'failed' | 'cancelled'; built: number },
    now: Date,
): void {
    const earlier = readRecord(outDir)?.builtAt ?? null;
    const whole = run.outcome === 'done' && (run.built > 0 || earlier === null);
    const record = { schemaVersion: 1, builtAt: whole ? now.toISOString() : earlier };
    fs.writeFileSync(path.join(outDir, RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`);
}

/** Whether a game's maps are built in `outDir`, and when. Counted by runs, not locations: a game
 * may build only meshes or routes. A build from before runs were recorded is unknown, never "not
 * built". */
export function readMapsBuilt(outDir: string): MapsBuilt {
    try {
        const record = readRecord(outDir);
        if (record)
            return record.builtAt ? { state: 'built', at: record.builtAt } : { state: 'none' };
        /* a run from before this was recorded (whole, cancelled or failed: it can't say) */
        return readIfThere(path.join(outDir, 'manifest.json')) !== null
            ? { state: 'unknown', reason: 'built before build times were recorded' }
            : { state: 'none' };
    } catch (e) {
        return { state: 'unknown', reason: e instanceof Error ? e.message : String(e) };
    }
}
