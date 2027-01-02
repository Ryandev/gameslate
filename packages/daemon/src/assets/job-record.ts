import type { LocalManifest } from '@mabelguide/sdk';
import { recordRun, type AssetCode } from './build-record.js';
import type { JobResult } from './job.js';
import { writeRunTimes, type RunClock } from './run-times.js';
import type { AssetStamps } from './stamps.js';

/* What a run writes down when it ends: the build record (SETTINGS-46) and its times (MAP-653). */

/** The parts of a run that its record is made from. */
export interface RecordedRun {
    job: { outDir: string; assetCode: AssetCode; partial?: boolean | undefined };
    result: JobResult;
    stamps: AssetStamps;
    clock: RunClock;
}

/** How a run ended. Any failed asset fails it: `extract-assets` exits 1, the cog says Failed.
 * Undeclared pin categories don't: they set only `extract-assets`' exit code (exitCodeOf). */
export function runOutcome(r: JobResult): 'done' | 'failed' | 'cancelled' {
    if (r.cancelled) return 'cancelled';
    return r.failed > 0 ? 'failed' : 'done';
}

/* Whether the run lists exactly what it built. Without recorded entries (first run, or older
 * stamps) a failed asset's earlier listing isn't known, a partial source builds only some of the
 * game's assets, and a run with a failed part may have read the wrong files and listed too little
 * (ASSETS-78): each adds to the earlier index rather than replace it. */
export function replacesIndex(run: RecordedRun): boolean {
    return runOutcome(run.result) === 'done' && run.stamps.knowIndex && !run.job.partial;
}

/* A partial run adds to the maps earlier ones left, so it replaces none of them; but a retry that
 * kept parts (up to date: stamped with this run's key, so by this code), whose stamps all carry
 * that key and cover every map the manifest now lists, holds only maps this code built or kept
 * (SETTINGS-190). So does a partial run that rebuilt every part, where the stamps say what each
 * earlier part listed. A cancelled run's stamps are only those of the parts it got to. */
function keptOnlyThisCodesParts(run: RecordedRun, written: LocalManifest): boolean {
    return (
        !run.result.cancelled &&
        run.stamps.knowIndex &&
        run.stamps.allMatchKey() &&
        run.stamps.coversLocations(Object.keys(written.locations))
    );
}

/* Every map is this run's when it replaced the index, or when there were none before it. */
export function recordJobRun(run: RecordedRun, hadMaps: boolean, written: LocalManifest): void {
    const { outDir, assetCode } = run.job;
    const { result } = run;
    const replacedAll = replacesIndex(run) || !hadMaps || keptOnlyThisCodesParts(run, written);
    recordRun(
        outDir,
        { outcome: runOutcome(result), built: result.built, replacedAll },
        assetCode,
        new Date(),
    );
    writeRunTimes(outDir, run.clock.times());
}
