/*! Derived from TASEmulators/BizHawk (MIT, Copyright (c) BizHawk team): DiscHasher.Calculate_PSX_BizIDHash and the CUE TOC it hashes (2.9.1) */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PSX_RAW_SECTOR_BYTES } from '@gameslate/sources/consoles/psx';

/*
 * BizHawk's own hash of a PlayStation disc, which a movie's header keeps as `SHA1` (8 hex digits
 * despite the label): a CRC-32 over the disc's table of contents (its session format, first and
 * last track, then for each of the 100 TOC slots the control bits, whether it exists, and its
 * LBA, each as a little-endian int32) and the first 26 raw sectors. A movie made on another
 * disc (another revision, a patched image) is refused before BizHawk starts. The TOC is built
 * from the `.cue` as BizHawk's CUE loader builds it: each track's LBA counts the files before
 * it and every PREGAP so far, and the session is CD-XA once a MODE2 track appears.
 */

const TOC_SLOTS = 100;
const HASHED_SECTORS = 26;
const FRAMES_PER_SECOND = 75;
const SECONDS_PER_MINUTE = 60;
/* SessionFormat in BizHawk's DiscTypes.cs */
const SESSION_CDDA = 0x00;
const SESSION_CDXA = 0x20;
/* CueTrackFlags: DATA is set on every track that isn't audio; FLAGS adds the others */
const CUE_FLAGS: Readonly<Record<string, number>> = { PRE: 1, DCP: 2, '4CH': 8 };
const DATA_FLAG = 4;

interface CueTrack {
    number: number;
    mode: 'MODE1/2352' | 'MODE2/2352' | 'AUDIO';
    flags: number;
    /** sectors of a PREGAP command: generated, not in the file */
    pregap: number;
    /** INDEX 01, in sectors from the start of its file */
    index1: number;
    file: number;
}

/** A cue sheet: its files (in order) and their tracks. */
export interface CueSheet {
    files: string[];
    tracks: CueTrack[];
}

const msf = (text: string, where: string): number => {
    const m = /^(\d+):(\d\d):(\d\d)$/.exec(text);
    if (!m) throw new Error(`${where}: "${text}" isn't mm:ss:ff`);
    return (Number(m[1]) * SECONDS_PER_MINUTE + Number(m[2])) * FRAMES_PER_SECOND + Number(m[3]);
};

function isMode(s: string): s is CueTrack['mode'] {
    return s === 'MODE1/2352' || s === 'MODE2/2352' || s === 'AUDIO';
}

/* one TRACK line's track, its INDEX 01 still to come */
function startTrack(args: string[], file: number, where: string): CueTrack {
    const mode = args[1]?.toUpperCase() ?? '';
    if (!isMode(mode))
        throw new Error(`${where}: track mode ${mode} (a raw 2352-byte image is what's read)`);
    return {
        number: Number(args[0]),
        mode,
        flags: mode === 'AUDIO' ? 0 : DATA_FLAG,
        pregap: 0,
        index1: -1,
        file,
    };
}

/* one command of a track: FLAGS, PREGAP, INDEX (anything else is refused) */
function trackCommand(track: CueTrack, command: string, args: string[], where: string): void {
    if (command === 'FLAGS')
        for (const flag of args) {
            const bit = CUE_FLAGS[flag.toUpperCase()];
            if (bit === undefined) throw new Error(`${where}: FLAGS ${flag} isn't hashed here`);
            track.flags |= bit;
        }
    else if (command === 'PREGAP') track.pregap = msf(args[0] ?? '', where);
    else if (command === 'INDEX' && Number(args[0]) === 1) track.index1 = msf(args[1] ?? '', where);
    else if (command !== 'INDEX')
        throw new Error(`${where}: ${command} isn't a cue command this hash reads`);
}

/** The files and tracks of a `.cue` (FILE … BINARY, TRACK, INDEX, PREGAP, FLAGS; REM and titles skipped). */
export function parseCue(text: string, cueName = 'the cue sheet'): CueSheet {
    const files: string[] = [];
    const tracks: CueTrack[] = [];
    /* a UTF-8 BOM (a cue saved by a Windows editor) goes with the line's trim(): it is whitespace */
    text.split(/\r?\n/).forEach((raw, i) => {
        const line = raw.trim();
        const where = `${cueName}:${i + 1}`;
        const [command = '', ...args] = line.match(/"[^"]*"|\S+/g) ?? [];
        const upper = command.toUpperCase();
        if (upper === '' || ['REM', 'TITLE', 'PERFORMER', 'CATALOG', 'SONGWRITER'].includes(upper))
            return;
        if (upper === 'FILE') {
            if (args.at(-1)?.toUpperCase() !== 'BINARY')
                throw new Error(`${where}: only BINARY files are read`);
            files.push((args[0] ?? '').replace(/^"(.*)"$/, '$1'));
        } else if (upper === 'TRACK') tracks.push(startTrack(args, files.length - 1, where));
        else {
            const track = tracks.at(-1);
            if (!track) throw new Error(`${where}: ${command} before any TRACK`);
            trackCommand(track, upper, args, where);
        }
    });
    if (files.length === 0 || tracks.length === 0) throw new Error(`${cueName} has no tracks`);
    const first = tracks[0];
    if (first && (first.pregap > 0 || first.index1 !== 0 || first.file !== 0))
        throw new Error(`${cueName}: track 1 doesn't start its first file (not read here)`);
    for (const t of tracks)
        if (t.index1 < 0) throw new Error(`${cueName}: track ${t.number} has no INDEX 01`);
    return { files, tracks };
}

/** The TOC BizHawk builds from a cue: per track its LBA; the session format; the lead-out. */
export function cueToc(sheet: CueSheet, fileSectors: readonly number[]) {
    const fileStart: number[] = [];
    let at = 0;
    for (const sectors of fileSectors) {
        fileStart.push(at);
        at += sectors;
    }
    let pregaps = 0;
    const tracks = sheet.tracks.map(t => {
        pregaps += t.pregap;
        return {
            number: t.number,
            control: t.flags & 0xf,
            lba: (fileStart[t.file] ?? 0) + pregaps + t.index1,
        };
    });
    /* CD-XA once any track of the session is MODE2, whichever it is (CUE_Compile.cs
     * UpdateDiscInfo, 2.9.1: the first MODE2 or CDI track sets it); a cue here has one session */
    const anyMode2 = sheet.tracks.some(t => t.mode === 'MODE2/2352');
    return {
        sessionFormat: anyMode2 ? SESSION_CDXA : SESSION_CDDA,
        first: sheet.tracks[0]?.number ?? 1,
        last: sheet.tracks.at(-1)?.number ?? 1,
        tracks,
        leadout: at + pregaps,
    };
}

/** BizHawk's PlayStation disc hash of a TOC and the disc's first 26 raw sectors: 8 hex digits, upper case. */
export function bizIdHash(toc: ReturnType<typeof cueToc>, firstSectors: Buffer): string {
    if (firstSectors.length !== HASHED_SECTORS * PSX_RAW_SECTOR_BYTES)
        throw new Error(`the disc is shorter than the ${HASHED_SECTORS} sectors the hash reads`);
    const ints: number[] = [toc.sessionFormat, toc.first, toc.last];
    for (let slot = 1; slot <= TOC_SLOTS; slot++) {
        const track = toc.tracks.find(t => t.number === slot);
        /* slot 100 is the lead-out: it exists, with control 0 */
        if (slot === TOC_SLOTS) ints.push(0, 1, toc.leadout);
        else if (track) ints.push(track.control, 1, track.lba);
        else ints.push(0, 0, 0);
    }
    const tocBytes = Buffer.alloc(ints.length * 4);
    ints.forEach((n, i) => tocBytes.writeInt32LE(n, i * 4));
    const crc = zlib.crc32(firstSectors, zlib.crc32(tocBytes));
    return crc.toString(16).toUpperCase().padStart(8, '0');
}

/** The cue's disc hash, as BizHawk computes it when it loads the disc. */
export function psxDiscHash(cuePath: string): string {
    const sheet = parseCue(fs.readFileSync(cuePath, 'utf8'));
    const dir = path.dirname(cuePath);
    const files = sheet.files.map(f => path.join(dir, f));
    const fileSectors = files.map(f => {
        const bytes = fs.statSync(f).size;
        if (bytes % PSX_RAW_SECTOR_BYTES !== 0)
            throw new Error(`a disc image file isn't whole ${PSX_RAW_SECTOR_BYTES}-byte sectors`);
        return bytes / PSX_RAW_SECTOR_BYTES;
    });
    const first = Buffer.alloc(HASHED_SECTORS * PSX_RAW_SECTOR_BYTES);
    const fd = fs.openSync(files[0] ?? '', 'r');
    try {
        const read = fs.readSync(fd, first, 0, first.length, 0);
        return bizIdHash(cueToc(sheet, fileSectors), first.subarray(0, read));
    } finally {
        fs.closeSync(fd);
    }
}
