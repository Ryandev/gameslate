import type { ConsoleImage, Platform } from '../platform.js';
import { n64BuildId, type N64Rom } from './n64.js';
import { n64RomSha1 } from './n64-sha1.js';
import {
    n64MemoryOf,
    readRomBytes,
    readRomHead,
    romFileFromCommandLine,
    withRamAnchor,
} from './n64-process.js';
import { RETROARCH_PROGRAM } from '../common/emulator-programs.js';

/* n64BuildId's form: the header's four-character game code, a dot, its version byte */
const N64_BUILD_ID = /^[A-Za-z0-9]{4}\.\d{1,3}$/;

/* The Nintendo 64 behind the Platform interface: a ROM file on the emulator's command line
 * (n64-process.ts), its RDRAM found by the game's boot code (n64.ts). */

/** An N64 game an emulator runs: the ROM's header facts, and the file they came from. */
export interface N64Image extends ConsoleImage {
    readonly platform: Platform<N64Image>;
    readonly rom: N64Rom;
}

/** How the platform reads ROM files: replaced in tests. */
export interface N64Files {
    readHead?: (path: string) => Uint8Array | null;
    readBytes?: (path: string, offset: number, length: number) => Uint8Array | null;
    sha1?: (path: string) => Promise<string>;
}

function n64Image(
    platform: Platform<N64Image>,
    rom: N64Rom,
    path: string,
    files: Required<N64Files>,
): N64Image {
    return {
        platform,
        rom,
        path,
        buildId: n64BuildId(rom),
        sha1: () => files.sha1(path),
        withRamAnchor: anchor =>
            n64Image(platform, withRamAnchor(rom, path, anchor, files.readBytes), path, files),
        /* N64 builds are told apart by header code and version alone: no other revision to name */
        unverifiedRevision: () => null,
        attach: (mem, commandLine, search) => n64MemoryOf(mem, rom, commandLine, search),
    };
}

/** The Nintendo 64, reading ROM files through `files` (the file system by default). */
export function createN64Platform(files: N64Files = {}): Platform<N64Image> {
    const reads: Required<N64Files> = {
        readHead: files.readHead ?? readRomHead,
        readBytes: files.readBytes ?? readRomBytes,
        sha1: files.sha1 ?? n64RomSha1,
    };
    const platform: Platform<N64Image> = {
        id: 'n64',
        label: 'Nintendo 64',
        emulatorPrograms: [RETROARCH_PROGRAM, /^(?:gopher64|mupen64plus)(?:\.exe)?$/i],
        launcherHint: "for ChimeraOS's N64 launcher, use ~/.local/bin/n64-gameslate",
        identify: args => {
            let file: ReturnType<typeof romFileFromCommandLine>;
            try {
                file = romFileFromCommandLine(args, reads.readHead);
            } catch (e) {
                throw new Error(
                    `an N64 ROM on the command line couldn't be read: ${e instanceof Error ? e.message : String(e)}`,
                    { cause: e },
                );
            }
            return file ? n64Image(platform, file.rom, file.path, reads) : null;
        },
        ownsBuildId: id => N64_BUILD_ID.test(id),
    };
    return platform;
}

export const n64Platform = createN64Platform();
