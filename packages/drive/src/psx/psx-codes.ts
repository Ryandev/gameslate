import fs from 'node:fs';
import { printCodes } from '../common/codes-report.js';
import { loadSeries, noPokes } from '../common/snapshot-series.js';
import { parsePsxCheats } from './psx-gameshark.js';

/* `gameslate drive codes` over PlayStation snapshots (`drive attract` on a disc): each value a
 * GameShark list names, read little-endian as the console holds it */

/* the N64's lists and runs need these; none applies to a PlayStation series */
const N64_ONLY = ['rom', 'version', 'flag-base', 'poked'] as const;

/** Runs `drive codes <dir> <cheats.txt> [--at …]` over PlayStation snapshots. */
export function runPsxCodes(
    dir: string,
    cheatsFile: string,
    flags: ReadonlyMap<string, string>,
): number {
    const given = N64_ONLY.find(f => flags.has(f));
    if (given) throw new Error(`--${given} doesn't apply to PlayStation snapshots`);
    const series = loadSeries(dir, { allowPoked: false, pokedFrames: noPokes });
    const other = series.find(s => s.layout.platform !== 'psx');
    if (other) throw new Error(`${dir} holds ${other.layout.platform} snapshots, not PlayStation`);
    return printCodes({
        dir,
        series,
        flags,
        cheatsFile,
        read: () => parsePsxCheats(fs.readFileSync(cheatsFile, 'utf8')),
        flagList: false,
        pastRam:
            "an address outside the 2 MB main RAM (the scratchpad or I/O), or another disc's code",
    });
}
