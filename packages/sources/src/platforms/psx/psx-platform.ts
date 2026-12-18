import { fileSha1 } from '../common/file-sha1.js';
import type { ConsoleImage, Platform } from '../platform.js';
import { psxBuildId, type PsxDisc } from './psx-disc.js';
import { psxNetcmdMemory } from './psx-netcmd.js';
import {
    discFileFromCommandLine,
    nodeDiscFs,
    psxMemoryOf,
    readPsxExeBytes,
    withPsxRamAnchor,
    type DiscFs,
} from './psx-process.js';
import { RETROARCH_PROGRAM } from '../common/emulator-programs.js';

/* psxBuildId's form: a serial (bootPathToSerial: `SLUS-01041`, or the boot file's own name
 * made safe), a dot, the boot EXE's CRC-32 in eight hex digits */
const PSX_BUILD_ID = /^[A-Za-z0-9._-]+\.[0-9a-f]{8}$/;

/* The PlayStation behind the Platform interface: a disc image on the emulator's command line
 * (psx-process.ts), its 2 MB RAM found by the boot executable's code (psx.ts). */

/** A PlayStation game an emulator runs: the disc's facts, and its data track's file. */
export interface PsxImage extends ConsoleImage {
    readonly platform: Platform<PsxImage>;
    readonly disc: PsxDisc;
}

/** How the platform reads disc files: replaced in tests. */
export interface PsxFiles {
    discFs?: DiscFs;
    readBytes?: (path: string, offset: number, length: number) => Uint8Array | null;
    sha1?: (path: string) => Promise<string>;
}

function psxImage(
    platform: Platform<PsxImage>,
    disc: PsxDisc,
    path: string,
    files: Required<PsxFiles>,
): PsxImage {
    const buildId = psxBuildId(disc);
    return {
        platform,
        disc,
        path,
        buildId,
        /* the data track file, as `drive attract` records it (dataTrackSha1) */
        sha1: () => files.sha1(path),
        withRamAnchor: anchor =>
            psxImage(platform, withPsxRamAnchor(disc, path, anchor, files.readBytes), path, files),
        /* a serial a plugin knows with another executable CRC is a revision it hasn't verified */
        unverifiedRevision: verified =>
            verified.some(id => id.startsWith(`${disc.serial}.`))
                ? `${disc.serial} (buildId ${buildId} not in verified offset table)`
                : null,
        attach: (mem, commandLine, search) => psxMemoryOf(mem, disc, commandLine, search),
        attachOverNetcmd: open => psxNetcmdMemory(open, disc),
    };
}

/** The PlayStation, reading disc files through `files` (the file system by default). */
export function createPsxPlatform(files: PsxFiles = {}): Platform<PsxImage> {
    const discFs = files.discFs ?? nodeDiscFs;
    const reads: Required<PsxFiles> = {
        discFs,
        readBytes: files.readBytes ?? ((p, o, l) => readPsxExeBytes(p, o, l, discFs)),
        sha1: files.sha1 ?? (p => fileSha1(p)),
    };
    const platform: Platform<PsxImage> = {
        id: 'psx',
        label: 'PlayStation',
        emulatorPrograms: [RETROARCH_PROGRAM],
        launcherHint: "for ChimeraOS's PS1 launcher, use ~/.local/bin/ps1-gameslate",
        identify: args => {
            let file: ReturnType<typeof discFileFromCommandLine>;
            try {
                file = discFileFromCommandLine(args, discFs);
            } catch (e) {
                /* a disc that's there but can't be read (EACCES, EIO, a parser fault) is said to
                 * the player, not taken for "not a game" */
                throw new Error(
                    `a PlayStation disc on the command line couldn't be read: ${e instanceof Error ? e.message : String(e)}`,
                    { cause: e },
                );
            }
            return file ? psxImage(platform, file.disc, file.path, reads) : null;
        },
        ownsBuildId: id => PSX_BUILD_ID.test(id),
    };
    return platform;
}

export const psxPlatform = createPsxPlatform();
