import { fileSha1 } from '../common/file-sha1.js';
import type { ConsoleImage, Platform } from '../platform.js';
import { PSX_BUILD_ID, psxBuildId, type PsxDisc } from './psx-disc.js';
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
        discSerial: disc.serial,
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
        buildIdForm: PSX_BUILD_ID,
        /* the emulators Windows opens (windows-memory.ts); the only console read on Windows so
         * far (SETTINGS-887) */
        windowsEmulators: ['duckstation-qt-x64-ReleaseLTCG.exe', 'retroarch.exe'],
        emulatorPrograms: [RETROARCH_PROGRAM],
        launcherHint: "for ChimeraOS's PS1 launcher, use ~/.local/bin/ps1-mabel",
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
