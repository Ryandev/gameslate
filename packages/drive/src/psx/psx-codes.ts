import { guard } from '@gameslate/sdk';
import fs from 'node:fs';
import { printCodes } from '../common/codes-report.js';
import { allowsPoked, loadSeries, type SeriesReading } from '../common/snapshot-series.js';
import { psxPokedFrames } from './psx-bizhawk.js';
import { parsePsxCheats } from './psx-gameshark.js';

/* `gameslate drive codes` over PlayStation snapshots (`drive attract` on a disc): each value a
 * GameShark list names, read little-endian as the console holds it */

/** A PlayStation series: a BizHawk replay's pokes and presses mark it (psx-bizhawk.ts); it has only ever been filed as ram.bin. */
export const PSX_SERIES: SeriesReading = { pokedFrames: psxPokedFrames, oldFormats: [] };

/** The flags `drive find` and `codes` take on a PlayStation series beyond every console's. */
export const PSX_SEARCH_FLAGS = { find: ['poked'], codes: ['poked'] } as const;

/** Runs `drive codes <dir> <cheats.txt> [--at …]` over PlayStation snapshots. */
export function runPsxCodes(
    dir: string,
    cheatsFile: string,
    flags: ReadonlyMap<string, string>,
): number {
    const series = loadSeries(dir, { ...PSX_SERIES, allowPoked: allowsPoked(flags) });
    const other = series.find(s => s.layout.platform !== 'psx');
    guard(!other, () => `${dir} holds ${other?.layout.platform} snapshots, not PlayStation`);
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
