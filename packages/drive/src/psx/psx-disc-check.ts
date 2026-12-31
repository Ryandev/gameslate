import { createHash, type Hash } from 'node:crypto';
import fs from 'node:fs';
import { guard } from '@mabelguide/sdk';
import {
    PSX_ISO_SECTOR_BYTES,
    PSX_RAW_SECTOR_BYTES,
    readPsxDiscExtent,
    type PsxDiscExtent,
} from '@mabelguide/sources/consoles/psx';
import type { DiscReport } from '../common/disc-report.js';
import {
    carriedSum,
    dataSum,
    isBlank,
    isInPlace,
    kindOfSector,
    writeAddress,
    writeRepairCodes,
    writeSum,
} from './psx-sector.js';

/*
 * Whether a copy of a PlayStation disc is whole, and which published disc it is. Each data sector is
 * held to its own checksum and its own address, and the copy's length to what the disc says of
 * itself. A copy whose sha1 is on no list can still hold the same data: the lists' discs differ from
 * it in the optional checksum of video and sound, or in repair codes a ripper wrote its own way. So
 * the sha1 is given as the copy is and with each of those two put right.
 */

const READ_SECTORS = 512;
const SECTORS_NAMED = 12;
/* a data track closes with two seconds of blank sectors, and a rip can leave out the last of them:
 * a Suikoden copy lacks 3, and matches the published disc once they are put back (2026-12-31) */
const CLOSING_GAP_SECTORS = 150;
const LEAD_IN_SECTORS = 150;

type Sums = Record<'copy' | 'track' | 'cleared' | 'repaired' | 'both', Hash>;

interface Counts {
    noHeader: number[];
    misplaced: number[];
    damaged: number[];
    otherMode: number[];
    ownCodes: number;
    blank: number;
    unsummed: number;
    summed: number;
    sound: number;
    blankSound: number;
}

function* sectorsOf(fd: number): Generator<{ sector: Buffer; at: number }> {
    const chunk = Buffer.alloc(READ_SECTORS * PSX_RAW_SECTOR_BYTES);
    for (let at = 0; ;) {
        const read = fs.readSync(fd, chunk, 0, chunk.length, at * PSX_RAW_SECTOR_BYTES);
        const whole = Math.floor(read / PSX_RAW_SECTOR_BYTES);
        if (whole === 0) return;
        for (let i = 0; i < whole; i++, at++)
            yield {
                sector: chunk.subarray(i * PSX_RAW_SECTOR_BYTES, (i + 1) * PSX_RAW_SECTOR_BYTES),
                at,
            };
    }
}

function readAt(fd: number, offset: number, length: number): Buffer {
    const bytes = Buffer.alloc(length);
    guard(fs.readSync(fd, bytes, 0, length, offset) === length, "the disc can't be read whole");
    return bytes;
}
const readSector = (fd: number, at: number): Buffer =>
    readAt(fd, at * PSX_RAW_SECTOR_BYTES, PSX_RAW_SECTOR_BYTES);

/* where the data ends and sound may begin: after the last sector with a data header, and never
 * before a file's end, so a header lost on the way is a fault and not the start of the sound */
function dataEndOf(fd: number, sectors: number, extent: PsxDiscExtent | null): number {
    let end = sectors;
    while (end > 0 && kindOfSector(readSector(fd, end - 1)) === 'not data') end--;
    return Math.max(end, Math.min(extent?.filesEnd ?? 0, sectors));
}

/** Counts what a sector of the data track shows, and gives it as each sum takes it. */
function lookAt(
    sector: Buffer,
    at: number,
    counts: Counts,
): Omit<Record<keyof Sums, Buffer>, 'copy' | 'track'> {
    const kind = kindOfSector(sector);
    const asIs = { cleared: sector, repaired: sector, both: sector };
    if (kind === 'not data') {
        counts.noHeader.push(at);
        return asIs;
    }
    if (!isInPlace(sector, at)) counts.misplaced.push(at);
    if (kind === 'other mode') {
        counts.otherMode.push(at);
        return asIs;
    }
    if (isBlank(sector)) counts.blank++;
    const carried = carriedSum(sector, kind);
    if (kind === 'form1') {
        if (carried !== dataSum(sector, kind)) counts.damaged.push(at);
        const repaired = Buffer.from(sector);
        writeRepairCodes(repaired);
        if (!repaired.equals(sector)) counts.ownCodes++;
        return { cleared: sector, repaired, both: repaired };
    }
    if (carried === dataSum(sector, kind)) counts.summed++;
    else if (carried === 0) counts.unsummed++;
    else counts.damaged.push(at);
    const cleared = Buffer.from(sector);
    writeSum(cleared, kind, 0);
    return { cleared, repaired: sector, both: cleared };
}

const named = (what: string, sectors: readonly number[]): string[] =>
    sectors.length
        ? [
              `${what}: ${sectors.length} (${sectors.slice(0, SECTORS_NAMED).join(' ')}${sectors.length > SECTORS_NAMED ? ' …' : ''})`,
          ]
        : [];
const isSilent = (counts: Counts): boolean =>
    counts.sound > 0 && counts.blankSound === counts.sound;
const when = (holds: boolean, text: string): string[] => (holds ? [text] : []);

/* why a copy can be short with nothing else wrong; none of it is known, only likely */
const whyShort = (short: number, counts: Counts): string[] => [
    ...when(
        short === LEAD_IN_SECTORS && isSilent(counts),
        'a likely reason is a silent sound track whose two-second lead-in the rip left out',
    ),
    ...when(counts.sound === 0, 'give the cue sheet if the sound is in other files'),
];

interface Length {
    wrong: string[];
    notChecked: string[];
    notes: string[];
    closingMissing: number;
}

/** The copy's length beside what the disc says of itself; `faults` is whether anything else is wrong. */
function lengthOf(
    sectors: number,
    extent: PsxDiscExtent | null,
    seen: { otherFiles: number; endsBlank: boolean; faults: boolean; counts: Counts },
): Length {
    const none: Length = { wrong: [], notChecked: [], notes: [], closingMissing: 0 };
    if (!extent || extent.volumeSectors === 0)
        return {
            ...none,
            notChecked: [
                "the disc's own size or its folders can't be read, so nothing says what may be missing",
            ],
        };
    const { volumeSectors: stated, filesEnd } = extent;
    const short = seen.otherFiles > 0 ? 0 : stated - sectors;
    const isFileLost = filesEnd > sectors;
    const lost = when(
        isFileLost,
        `a file on the disc ends at sector ${filesEnd}, past the ${sectors} this copy holds`,
    );
    if (short <= 0) return { ...none, wrong: lost };
    const shortOf = `it is ${short} sectors short of the ${stated} the disc states`;
    if (!isFileLost && seen.endsBlank && short <= CLOSING_GAP_SECTORS)
        return {
            ...none,
            notes: [
                `${shortOf}. It ends in blank sectors and no file lies past its end, so the missing ones may be blank too; the sums to look up take them as blank`,
            ],
            closingMissing: short,
        };
    if (isFileLost || seen.faults)
        return {
            ...none,
            wrong: [`${short} sectors fewer than the ${stated} the disc states`, ...lost],
        };
    const held = `${shortOf}, and no file lies past its end: nothing says what the missing ones held`;
    return { ...none, notChecked: [[held, ...whyShort(short, seen.counts)].join('; ')] };
}

const checkedLine = (notes: readonly string[]): string =>
    [
        'checked: every data sector is in its place, each that carries a checksum matches it, and no file ends past the copy.',
        ...when(notes.length > 0, `What the copy alone can't settle: ${notes.join('; ')}.`),
        'Look the sums up: one on a published list settles the rest',
    ].join(' ');

/** Reads every sector once: what they show, and the sums over them. */
function lookThrough(fd: number, { size, dataEnd }: { size: number; dataEnd: number }) {
    const counts: Counts = {
        noHeader: [],
        misplaced: [],
        damaged: [],
        otherMode: [],
        ownCodes: 0,
        blank: 0,
        unsummed: 0,
        summed: 0,
        sound: 0,
        blankSound: 0,
    };
    const sums: Sums = {
        copy: createHash('sha1'),
        track: createHash('sha1'),
        cleared: createHash('sha1'),
        repaired: createHash('sha1'),
        both: createHash('sha1'),
    };
    let endsBlank = false;
    for (const { sector, at } of sectorsOf(fd)) {
        sums.copy.update(sector);
        if (at >= dataEnd) {
            counts.sound++;
            if (sector.every(byte => byte === 0)) counts.blankSound++;
            endsBlank = false;
            continue;
        }
        const { cleared, repaired, both } = lookAt(sector, at, counts);
        sums.track.update(sector);
        sums.cleared.update(cleared);
        sums.repaired.update(repaired);
        sums.both.update(both);
        endsBlank = kindOfSector(sector) !== 'not data' && isBlank(sector);
    }
    const left = size % PSX_RAW_SECTOR_BYTES;
    sums.copy.update(readAt(fd, size - left, left));
    return { counts, sums, left, endsBlank };
}

/* what the copy alone can't settle */
const notesOf = (counts: Counts, otherFiles: number): string[] => [
    ...when(counts.blank > 0, `${counts.blank} sectors are blank, as good discs' can be`),
    ...when(counts.unsummed > 0, `${counts.unsummed} video or sound sectors carry no checksum`),
    ...when(
        counts.sound > 0,
        `${counts.sound} sectors after the data, sound tracks if the disc has them, carry none`,
    ),
    ...when(
        otherFiles > 0,
        `the sound tracks in ${otherFiles} other files weren't looked at, so its length wasn't held to the size the disc states`,
    ),
];

function factsOf(dataEnd: number, counts: Counts, sums: Sums): string[] {
    return [
        `data sectors: ${dataEnd}`,
        `video and sound sectors in them: ${counts.summed} with their optional checksum, ${counts.unsummed} without`,
        `sectors whose repair codes aren't the standard ones: ${counts.ownCodes}`,
        ...when(
            counts.sound > 0,
            `to look up, the data track as it is: ${sums.track.digest('hex')}`,
        ),
        `to look up, with the optional checksums empty: ${sums.cleared.digest('hex')}`,
        `to look up, with the standard repair codes: ${sums.repaired.digest('hex')}`,
        `to look up, with both: ${sums.both.digest('hex')}`,
    ];
}

function reportOf(fd: number, otherFiles: number): DiscReport {
    const { size } = fs.fstatSync(fd);
    const sectors = Math.floor(size / PSX_RAW_SECTOR_BYTES);
    const extent = readPsxDiscExtent((offset, length) =>
        offset + length <= size ? readAt(fd, offset, length) : null,
    );
    const dataEnd = dataEndOf(fd, sectors, extent);
    const { counts, sums, left, endsBlank } = lookThrough(fd, { size, dataEnd });
    const faults = [
        ...named('sectors with no data header', counts.noHeader),
        ...named('sectors out of their place on the disc', counts.misplaced),
        ...named("sectors whose data doesn't match their own checksum", counts.damaged),
        ...when(left > 0, `the file ends ${left} bytes into a sector`),
    ];
    const length = lengthOf(sectors, extent, {
        otherFiles,
        endsBlank,
        faults: faults.length > 0,
        counts,
    });
    for (let i = 0; i < length.closingMissing; i++) {
        /* the address is in neither of the sector's codes, so a blank one can be moved as it is */
        const blank = readSector(fd, sectors - 1);
        writeAddress(blank, sectors + i);
        for (const sum of [sums.cleared, sums.repaired, sums.both]) sum.update(blank);
    }
    return {
        facts: factsOf(dataEnd, counts, sums),
        sha1: sums.copy.digest('hex'),
        wrong: [...length.wrong, ...faults],
        notChecked: [
            ...length.notChecked,
            ...named('sectors of another mode', counts.otherMode),
            ...when(
                isSilent(counts),
                `${counts.sound} sectors after the data are all blank: a silent sound track, or a copy that lost its end`,
            ),
        ],
        checked: checkedLine([...length.notes, ...notesOf(counts, otherFiles)]),
    };
}

/** What `file`, a disc's data track in raw sectors, holds; `otherFiles` of the cue sheet hold its sound. */
export function checkPsxDisc(file: string, otherFiles = 0): DiscReport {
    const fd = fs.openSync(file, 'r');
    try {
        const { size } = fs.fstatSync(fd);
        if (size % PSX_ISO_SECTOR_BYTES === 0 && kindOfSector(readSector(fd, 0)) === 'not data') {
            const why =
                'a 2048-byte image leaves out the checksums and addresses; take a raw (2352-byte) one';
            return { facts: [], wrong: [], notChecked: [why], checked: '' };
        }
        return reportOf(fd, otherFiles);
    } finally {
        fs.closeSync(fd);
    }
}
