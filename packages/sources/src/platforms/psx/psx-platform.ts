import type { ConsoleImage, Platform } from '../platform.js';
import { psxBuildId, type PsxDisc } from './psx-disc.js';
import {
    discFileFromCommandLine,
    nodeDiscFs,
    psxMemoryOf,
    readPsxExeBytes,
    withPsxRamAnchor,
    type DiscFs,
} from './psx-process.js';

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
        withRamAnchor: anchor =>
            psxImage(platform, withPsxRamAnchor(disc, path, anchor, files.readBytes), path, files),
        /* a serial a plugin knows with another executable CRC is a revision it hasn't verified */
        unverifiedRevision: verified =>
            verified.some(id => id.startsWith(`${disc.serial}.`))
                ? `${disc.serial} (buildId ${buildId} not in verified offset table)`
                : null,
        attach: (mem, commandLine, search) => psxMemoryOf(mem, disc, commandLine, search),
    };
}

/** The PlayStation, reading disc files through `files` (the file system by default). */
export function createPsxPlatform(files: PsxFiles = {}): Platform<PsxImage> {
    const discFs = files.discFs ?? nodeDiscFs;
    const reads: Required<PsxFiles> = {
        discFs,
        readBytes: files.readBytes ?? ((p, o, l) => readPsxExeBytes(p, o, l, discFs)),
    };
    const platform: Platform<PsxImage> = {
        id: 'psx',
        label: 'PlayStation',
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
    };
    return platform;
}

export const psxPlatform = createPsxPlatform();
