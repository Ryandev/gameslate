import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { unverifiedDiscRevision } from '../common/disc-revision.js';
import { readFileStart } from '../common/file-start.js';
import type { ConsoleImage, Platform } from '../platform.js';
import {
    DREAMCAST_BUILD_ID,
    dreamcastBuildId,
    firstSectorData,
    highDensityDataTracks,
    parseGdi,
    readIpBin,
    type DreamcastDisc,
} from './dreamcast-disc.js';
import { dreamcastMemoryOf, FLYCAST_RAM_OBJECT } from './dreamcast-memory.js';
import { RETROARCH_PROGRAM } from '../common/emulator-programs.js';

/*
 * The Dreamcast behind the Platform interface, in RetroArch's Flycast core (ChimeraOS's
 * /usr/bin/dreamcast, under deploy/dreamcast-gameslate). Which game: the `.gdi` on the command
 * line, by the IP.BIN at the start of its high-density area. Its memory: dreamcast-memory.ts.
 * Only `.gdi` images are read: a `.chd` is compressed (and PlayStation discs use the form too), a
 * `.cdi` is DiscJuggler's own layout; each would need its own reader for IP.BIN and the sha1.
 */

const log = createDebug('gameslate:dreamcast');

const GDI = /\.gdi$/i;
/* a .gdi lists at most 99 tracks of a few dozen characters */
const GDI_MAX_BYTES = 16 * 1024;

const reasonOf = (e: unknown) =>
    e instanceof Error && 'code' in e && typeof e.code === 'string'
        ? e.code
        : e instanceof Error
          ? e.message
          : String(e);

/** A Dreamcast game an emulator runs: its IP.BIN, and the data tracks of its high-density area
 * (the first is the image's file: IP.BIN is there). */
export interface DreamcastImage extends ConsoleImage {
    readonly platform: Platform<DreamcastImage>;
    readonly disc: DreamcastDisc;
    readonly tracks: readonly string[];
}

/** How the platform reads disc images: replaced in tests. */
export interface DreamcastFiles {
    /** the file's first `length` bytes (fewer when it's shorter); null when it isn't there (or is
     * a folder); throws when it can't be read */
    readHead?: (path: string, length: number) => Uint8Array | null;
    /** the sha1 of the files' bytes one after another */
    sha1?: (paths: readonly string[]) => Promise<string>;
}

/** The sha1 of `files` read one after another, streamed; rejects, naming the file by its name
 * alone, when one can't be read or isn't a regular file (a `.gdi` can name `/dev/zero` or a
 * FIFO, which would never end). */
export async function tracksSha1(files: readonly string[]): Promise<string> {
    const hash = createHash('sha1');
    for (const file of files) {
        try {
            const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
            if (!fs.fstatSync(fd).isFile()) {
                fs.closeSync(fd);
                throw new Error('not a regular file');
            }
            const stream = fs.createReadStream('', { fd, highWaterMark: 1024 * 1024 });
            for await (const chunk of stream) {
                if (!(chunk instanceof Uint8Array)) throw new Error('read as text');
                hash.update(chunk);
            }
        } catch (e) {
            throw new Error(`${path.basename(file)} couldn't be hashed: ${reasonOf(e)}`, {
                cause: e,
            });
        }
    }
    return hash.digest('hex');
}

function dreamcastImage(
    platform: Platform<DreamcastImage>,
    disc: DreamcastDisc,
    tracks: readonly string[],
    files: Required<DreamcastFiles>,
): DreamcastImage {
    const buildId = dreamcastBuildId(disc);
    const [first = ''] = tracks;
    return {
        platform,
        disc,
        tracks,
        path: first,
        otherFiles: tracks.slice(1),
        buildId,
        /* the high-density area's data tracks: IP.BIN names the code's version, the sha1 covers
         * the code and the data files (a patched or re-dumped image) */
        sha1: () => files.sha1(tracks),
        withRamAnchor: () => {
            throw new Error(
                `${path.basename(first)}: a Dreamcast game's memory is found by Flycast's name for it, so a RAM anchor isn't read`,
            );
        },
        unverifiedRevision: verified => unverifiedDiscRevision(disc.product, buildId, verified),
        attach: (mem, commandLine, search) => dreamcastMemoryOf(mem, disc, commandLine, search),
    };
}

/* The disc a `.gdi` names, and its high-density data tracks' files; null when the file isn't a
 * `.gdi` or isn't there. Throws when it is one and can't be read. */
function readGdiDisc(
    gdi: string,
    readHead: Required<DreamcastFiles>['readHead'],
): { disc: DreamcastDisc; tracks: string[] } | null {
    const head = readHead(gdi, GDI_MAX_BYTES);
    const listed = head ? parseGdi(new TextDecoder().decode(head)) : null;
    if (!listed) return null;
    const area = highDensityDataTracks(listed);
    const tracks = area.map(t => path.resolve(path.dirname(gdi), t.file));
    const [first] = area;
    const [firstFile] = tracks;
    if (!first || !firstFile) return null;
    const sector = readHead(firstFile, first.sectorBytes);
    if (!sector) throw new Error(`the .gdi's track ${first.number} isn't there`);
    const data = firstSectorData(sector, first.sectorBytes);
    if (!data) throw new Error(`track ${first.number} is shorter than a sector`);
    const disc = readIpBin(data);
    if (!disc) throw new Error(`track ${first.number} doesn't start with a Dreamcast IP.BIN`);
    /* the later tracks are hashed whole: each must be a file (readHead says null for a FIFO or
     * a device, as for a missing file) */
    area.slice(1).forEach((track, i) => {
        if (!readHead(tracks[i + 1] ?? '', 1)) {
            throw new Error(`the .gdi's track ${track.number} isn't there`);
        }
    });
    return { disc, tracks };
}

/** The Dreamcast, reading disc images through `files` (the file system by default). */
export function createDreamcastPlatform(files: DreamcastFiles = {}): Platform<DreamcastImage> {
    const reads: Required<DreamcastFiles> = {
        readHead: files.readHead ?? readFileStart,
        sha1: files.sha1 ?? tracksSha1,
    };
    /* the build id last said for each image: identify runs on every scan */
    const logged = new Map<string, string>();
    const platform: Platform<DreamcastImage> = {
        id: 'dreamcast',
        label: 'Dreamcast',
        emulatorPrograms: [RETROARCH_PROGRAM, /^flycast(?:\.exe)?$/i],
        launcherHint: "for ChimeraOS's Dreamcast launcher, use ~/.local/bin/dreamcast-gameslate",
        identify: args => {
            for (const arg of args) {
                if (!GDI.test(arg)) continue;
                let found: ReturnType<typeof readGdiDisc>;
                try {
                    found = readGdiDisc(arg, reads.readHead);
                } catch (e) {
                    /* a disc that's there but can't be read is said to the player, not taken for
                     * "not a game"; by its file's name and the error's code, as Node's message
                     * carries the whole path and with it the player's folders */
                    throw new Error(
                        `a Dreamcast disc on the command line couldn't be read: ${reasonOf(e)} (${path.basename(arg)})`,
                        { cause: e },
                    );
                }
                if (!found) continue;
                const image = dreamcastImage(platform, found.disc, found.tracks, reads);
                if (logged.get(arg) !== image.buildId) {
                    logged.set(arg, image.buildId);
                    log('%s on the command line (disc %d)', image.buildId, found.disc.discNumber);
                }
                return image;
            }
            return null;
        },
        ownsBuildId: id => DREAMCAST_BUILD_ID.test(id),
        ramObject: FLYCAST_RAM_OBJECT,
    };
    return platform;
}

export const dreamcastPlatform = createDreamcastPlatform();
