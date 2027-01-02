import {
    guard,
    type AssetDescriptor,
    type AssetOutputWire,
    type LocalManifest,
} from '@mabelguide/sdk';
import { recordRun, type AssetCode } from './build-record.js';
import { partsInOtherFormat } from './job-format.js';
import type { JobEvent } from './job.js';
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
    job: {
        partial?: boolean;
        onlyParts?: readonly string[];
        outDir: string;
        assetCode: AssetCode;
    };
    result: { cancelled: boolean; failed: number; built: number };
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

/* Why a run of only some parts can't write this part: its pictures are in a format the parts not
 * asked for aren't in, so the index, which names files of one format only, would drop those
 * parts' pictures (ASSETS-80). Said before the part is written; null when nothing is dropped. */
export function formatRefusal(
    outputs: readonly AssetOutputWire[],
    unasked: readonly AssetDescriptor[],
    filesOf: (id: string) => readonly string[],
): string | null {
    const [format] = outputs.flatMap(output =>
        output.kind === 'image' ? [output.encoding?.format ?? 'png'] : [],
    );
    const dropped = partsInOtherFormat(format ?? null, unasked, filesOf);
    if (dropped.length === 0) return null;
    const names = dropped.map(part => part.id).join(', ');
    return `the pictures of ${names} are not in ${format}, which this build writes, and a build of some parts would leave them out: build the whole game, without --part`;
}

/* Whether the run lists exactly what it built. Without recorded entries (first run, or older
 * stamps) a failed asset's earlier listing isn't known, a partial source builds only some of the
 * game's assets, and a run with a failed part may have read the wrong files and listed too little
 * (ASSETS-78): each adds to the earlier index rather than replace it. */
export function replacesIndex(run: IndexRun): boolean {
    return runOutcome(run.result) === 'done' && run.stamps.knowIndex && !run.job.partial;
}

/* The walk graphs of these parts (written this run, or kept as up to date). The lists on disk
 * still name the ones an earlier build made and this one no longer does, whose links lead to
 * floors this build changed. */
export function ownNavs(run: IndexRun, parts: readonly AssetDescriptor[]): Set<string> {
    return new Set(
        parts.flatMap(part =>
            run.stamps
                .indexOf(part.id)
                .entries.filter(entry => entry.list === 'navs')
                .map(entry => entry.id),
        ),
    );
}

/* Writes the lists for good. Walk data is judged on the lists once written, and a part it fails
 * makes the run one that replaces nothing (ASSETS-79): so the lists go out first without dropping
 * anything, the walk data is judged (`judge` fails the parts it finds bad), and only a run still
 * clean then writes the lists that replace the earlier ones. `replacing` tells `judge` that the
 * run may replace: it then judges only this run's own places and graphs, for an earlier build's
 * are dropped by that write and are left to the run that built them. */
export function finishLists(
    run: IndexRun,
    judge: (places: LocalManifest, replacing: boolean) => void,
): LocalManifest {
    const mayReplace = replacesIndex(run);
    const written = run.writer.finish({ complete: false });
    const own = Object.entries(written.locations).filter(([id]) => run.current.has(id));
    judge(mayReplace ? { ...written, locations: Object.fromEntries(own) } : written, mayReplace);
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

/* Every map is this run's when it replaced the index, or when there were none before it, and
 * the run made every part the plugin lists: parts asked for are the game only when this code
 * holds a stamp for each (ASSETS-80), else no first time or code is recorded. */
export function recordJobRun(
    run: IndexRun,
    listed: readonly AssetDescriptor[],
    hadMaps: boolean,
    written: LocalManifest,
): void {
    const { outDir, assetCode, onlyParts } = run.job;
    const { result } = run;
    const coversGame = !onlyParts || run.stamps.coversParts(listed.map(part => part.id));
    const replacedAll =
        coversGame && (replacesIndex(run) || !hadMaps || keptOnlyThisCodesParts(run, written));
    const outcome = runOutcome(result);
    recordRun(
        outDir,
        { outcome, built: result.built, replacedAll, coversGame },
        assetCode,
        new Date(),
    );
}

/* The files of the parts a `--part` run wasn't asked to build and that are up to date: a part
 * asked for may draw their floorplans, and the writer lists the files it has seen. */
export function keepUnaskedFiles(
    run: Pick<IndexRun, 'stamps' | 'writer'>,
    unasked: readonly AssetDescriptor[],
): void {
    for (const part of unasked)
        if (run.stamps.isUpToDate(part.id)) run.writer.keepFiles(run.stamps.getFiles(part.id));
}

/* Which listed part wrote this floor's walk graph, and whether the run was asked to build it. A
 * floor of a part not asked for is left to the run that built it, and so is one no part owns when
 * parts were asked for (`--part`, ASSETS-80). */
export function ownerOfNav(
    run: Pick<IndexRun, 'stamps' | 'job'>,
    parts: { asked: readonly AssetDescriptor[]; listed: readonly AssetDescriptor[] },
    layer: string,
): { owner: AssetDescriptor | undefined; leftToOthers: boolean } {
    const owner = parts.listed.find(part =>
        run.stamps
            .indexOf(part.id)
            .entries.some(entry => entry.list === 'navs' && entry.id === layer),
    );
    const asked = owner !== undefined && parts.asked.some(part => part.id === owner.id);
    return { owner, leftToOthers: run.job.onlyParts !== undefined && !asked };
}

/** The parts finished of those asked for: built, kept as up to date, or failed. */
export const doneCount = (run: {
    total: number;
    result: { built: number; upToDate: number; failed: number };
}) => Math.min(run.total, run.result.built + run.result.upToDate + run.result.failed);

/** What `sortOut` reads and writes of a run. */
interface SortRun {
    stamps: AssetStamps;
    writer: AssetWriter;
    hooks: { onEvent: (event: JobEvent) => void };
    total: number;
    result: { built: number; upToDate: number; failed: number };
    /** locations this plugin's asset code built: written this run, or kept as up to date */
    current: Set<string>;
}

/* What is to be built, and what an earlier run built from the same code and inputs, which is listed as it is. */
export function sortOut(run: SortRun, assets: readonly AssetDescriptor[]) {
    const stale: AssetDescriptor[] = [];
    const kept: AssetDescriptor[] = [];
    for (const asset of assets) {
        if (!run.stamps.isUpToDate(asset.id)) {
            stale.push(asset);
            continue;
        }
        kept.push(asset);
        run.result.upToDate++;
        const index = run.stamps.indexOf(asset.id);
        run.writer.keep(index, run.stamps.formatOf(asset.id));
        for (const id of index.locations) run.current.add(id);
        run.writer.keepFiles(run.stamps.getFiles(asset.id));
        run.hooks.onEvent({
            kind: 'upToDate',
            id: asset.id,
            label: asset.label,
            done: doneCount(run),
            total: run.total,
        });
    }
    return { stale, kept };
}
