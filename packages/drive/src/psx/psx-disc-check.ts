import { createHash, type Hash } from 'node:crypto';
import fs from 'node:fs';
import { PSX_RAW_SECTOR_BYTES } from '@mabelguide/sources/consoles/psx';
import type { DiscReport } from '../common/disc-report.js';
import { carriedSum, dataSum, kindOfSector, writeRepairCodes, writeSum } from './psx-sector.js';

/*
 * Whether a copy of a PlayStation disc is whole, and which published disc it is. A copy whose
 * sha1 is on no list can still hold the same data: the lists' discs differ from it in the
 * optional checksum of video and sound, or in repair codes a ripper wrote its own way. So each
 * sector's data is held to its own checksum, and the sha1 is given as the copy is and with each of
 * those two put right.
 */

const READ_SECTORS = 512;
const SECTORS_NAMED = 12;

type Sums = Record<'asIs' | 'cleared' | 'repaired' | 'both', Hash>;

const newSums = (): Sums => ({
    asIs: createHash('sha1'),
    cleared: createHash('sha1'),
    repaired: createHash('sha1'),
    both: createHash('sha1'),
});

class SectorCounts {
    dataSectors = 0;
    laterSectors = 0;
    otherMode = 0;
    sounds = { right: 0, empty: 0 };
    ownCodes = 0;
    damaged: number[] = [];
}

function addForm1(sector: Buffer, at: number, counts: SectorCounts, sums: Sums): void {
    if (carriedSum(sector, 'form1') !== dataSum(sector, 'form1')) counts.damaged.push(at);
    const repaired = Buffer.from(sector);
    writeRepairCodes(repaired);
    if (!repaired.equals(sector)) counts.ownCodes++;
    sums.cleared.update(sector);
    sums.repaired.update(repaired);
    sums.both.update(repaired);
}

function addForm2(sector: Buffer, at: number, counts: SectorCounts, sums: Sums): void {
    const carried = carriedSum(sector, 'form2');
    if (carried === dataSum(sector, 'form2')) counts.sounds.right++;
    else if (carried === 0) counts.sounds.empty++;
    else counts.damaged.push(at);
    const cleared = Buffer.from(sector);
    writeSum(cleared, 'form2', 0);
    sums.cleared.update(cleared);
    sums.repaired.update(sector);
    sums.both.update(cleared);
}

function addSector(sector: Buffer, at: number, counts: SectorCounts, sums: Sums): void {
    const kind = kindOfSector(sector);
    if (kind === 'not data' || counts.laterSectors > 0) {
        /* sound tracks in the same file come after the data; data after them is a broken sector's */
        if (kind !== 'not data') counts.damaged.push(at);
        counts.laterSectors++;
        return;
    }
    counts.dataSectors++;
    sums.asIs.update(sector);
    if (kind === 'form1') addForm1(sector, at, counts, sums);
    else if (kind === 'form2') addForm2(sector, at, counts, sums);
    else {
        counts.otherMode++;
        for (const sum of [sums.cleared, sums.repaired, sums.both]) sum.update(sector);
    }
}

/* gives each whole sector of the file; the bytes left over at its end */
function readSectors(file: string, each: (sector: Buffer, at: number) => void): number {
    const fd = fs.openSync(file, 'r');
    try {
        const chunk = Buffer.alloc(READ_SECTORS * PSX_RAW_SECTOR_BYTES);
        for (let at = 0; ;) {
            const read = fs.readSync(fd, chunk, 0, chunk.length, at * PSX_RAW_SECTOR_BYTES);
            const whole = Math.floor(read / PSX_RAW_SECTOR_BYTES);
            if (whole === 0) return read;
            for (let i = 0; i < whole; i++, at++)
                each(chunk.subarray(i * PSX_RAW_SECTOR_BYTES, (i + 1) * PSX_RAW_SECTOR_BYTES), at);
        }
    } finally {
        fs.closeSync(fd);
    }
}

/** What `file`, a disc's data track in raw sectors, holds. */
export function checkPsxDisc(file: string): DiscReport {
    const counts = new SectorCounts();
    const sums = newSums();
    const left = readSectors(file, (sector, at) => addSector(sector, at, counts, sums));
    const { damaged, sounds } = counts;
    const more = damaged.length > SECTORS_NAMED ? ' …' : '';
    const named = damaged.slice(0, SECTORS_NAMED).join(' ');
    return {
        facts: [
            `data sectors: ${counts.dataSectors}`,
            ...(counts.laterSectors
                ? [`sectors after the data (sound tracks), left out: ${counts.laterSectors}`]
                : []),
            ...(counts.otherMode
                ? [`sectors of another mode, not checked: ${counts.otherMode}`]
                : []),
            `video and sound sectors: ${sounds.right} with their optional checksum, ${sounds.empty} without`,
            `sectors whose repair codes aren't the standard ones: ${counts.ownCodes}`,
            `sha1 as it is: ${sums.asIs.digest('hex')}`,
            `sha1 with the optional checksums empty: ${sums.cleared.digest('hex')}`,
            `sha1 with the standard repair codes: ${sums.repaired.digest('hex')}`,
            `sha1 with both: ${sums.both.digest('hex')}`,
        ],
        problems: [
            ...(damaged.length
                ? [
                      `sectors whose data doesn't match their own checksum: ${damaged.length} (${named}${more})`,
                  ]
                : []),
            ...(left ? [`the file ends ${left} bytes into a sector`] : []),
            ...(counts.dataSectors ? [] : ['no raw 2352-byte data sector at its start']),
        ],
    };
}
