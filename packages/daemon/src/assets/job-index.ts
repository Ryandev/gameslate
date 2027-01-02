import { guard, type AssetDescriptor, type LocalManifest } from '@mabelguide/sdk';
import type { AssetStamps } from './stamps.js';
import type { AssetWriter } from './writer.js';

/* What a run's lists hold: the parts it builds, whether its lists replace the earlier ones
 * (ASSETS-78, ASSETS-79), and whether its maps are all this code's. */

/** How a run ended. Any failed asset fails it: `extract-assets` exits 1, the cog says Failed.
 * Undeclared pin categories don't: they set only `extract-assets`' exit code (exitCodeOf). */
export function runOutcome(r: {
    cancelled: boolean;
    failed: number;
}): 'done' | 'failed' | 'cancelled' {
    if (r.cancelled) return 'cancelled';
    return r.failed > 0 ? 'failed' : 'done';
}

/** What of a run these rules read. */
export interface IndexRun {
    job: { partial?: boolean };
    result: { cancelled: boolean; failed: number };
    stamps: AssetStamps;
    writer: AssetWriter;
    /** locations this plugin's asset code built: written this run, or kept as up to date */
    current: ReadonlySet<string>;
}

/* The listed parts, or only those asked for; one the plugin doesn't list stops the build before
 * anything is written, for a typo would otherwise build nothing and look like a clean run (ASSETS-80). */
export function partsAsked(
    listed: readonly AssetDescriptor[],
    only: readonly string[] | undefined,
): readonly AssetDescriptor[] {
    if (only === undefined) return listed;
    const unknown = only.filter(id => !listed.some(asset => asset.id === id));
    guard(unknown.length === 0, () => `the plugin lists no part called ${unknown.join(', ')}`);
    return listed.filter(asset => only.includes(asset.id));
}

/* Whether the run lists exactly what it built. Without recorded entries (first run, or older
 * stamps) a failed asset's earlier listing isn't known, a partial source builds only some of the
 * game's assets, and a run with a failed part may have read the wrong files and listed too little
 * (ASSETS-78): each adds to the earlier index rather than replace it. */
export function replacesIndex(run: IndexRun): boolean {
    return runOutcome(run.result) === 'done' && run.stamps.knowIndex && !run.job.partial;
}

/* Writes the lists for good. Walk data is judged on the lists once written, and a part it fails
 * makes the run one that replaces nothing (ASSETS-79): so the lists go out first without dropping
 * anything, the walk data of this run's own places is judged (`judge` fails the parts it finds
 * bad), and only a run still clean then writes the lists that replace the earlier ones. An earlier
 * build's places are left to the run that built them. */
export function finishLists(run: IndexRun, judge: (places: LocalManifest) => void): LocalManifest {
    const mayReplace = replacesIndex(run);
    const written = run.writer.finish({ complete: false });
    const own = Object.entries(written.locations).filter(([id]) => run.current.has(id));
    judge(mayReplace ? { ...written, locations: Object.fromEntries(own) } : written);
    return mayReplace && replacesIndex(run) ? run.writer.finish({ complete: true }) : written;
}

/* A partial run adds to the maps earlier ones left, so it replaces none of them; but a retry that
 * kept parts (up to date: stamped with this run's key, so by this code), whose stamps all carry
 * that key and cover every map the manifest now lists, holds only maps this code built or kept
 * (SETTINGS-190). So does a partial run that rebuilt every part, where the stamps say what each
 * earlier part listed. A cancelled run's stamps are only those of the parts it got to. */
export function keptOnlyThisCodesParts(run: IndexRun, written: LocalManifest): boolean {
    return (
        !run.result.cancelled &&
        run.stamps.knowIndex &&
        run.stamps.allMatchKey() &&
        run.stamps.coversLocations(Object.keys(written.locations))
    );
}
