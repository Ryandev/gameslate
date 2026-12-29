import fs from 'node:fs';
import path from 'node:path';
import { unverifiedDiscRevision } from '../common/disc-revision.js';
import { RETROARCH_PROGRAM } from '../common/emulator-programs.js';
import { readFileStart } from '../common/file-start.js';
import type { ConsoleImage, Platform } from '../platform.js';
import { snesMemoryOf } from './snes-memory.js';
import {
    readSnesRom,
    SNES_BUILD_ID,
    SNES_HEAD_BYTES,
    snesBuildId,
    snesGameId,
    snesRomSha1,
    UNTITLED,
    type SnesRom,
} from './snes-rom.js';

/*
 * The Super Nintendo behind the Platform interface: a cartridge file on the emulator's command
 * line (snes-rom.ts), its work RAM found through Snes9x's own table of it (snes-memory.ts). What
 * isn't handled is listed in docs/platforms.md.
 */

const ROM_FILE = /\.(sfc|smc)$/i;

/** A Super Nintendo game an emulator runs: its cartridge's header, and the file it came from. */
export interface SnesImage extends ConsoleImage {
    readonly platform: Platform<SnesImage>;
    readonly rom: SnesRom;
}

/** How the platform reads cartridge files: replaced in tests. */
export interface SnesFiles {
    /** the file's first `length` bytes (fewer when it's shorter); null when it isn't there;
     * throws when it can't be read */
    readHead?: (path: string, length: number) => Uint8Array | null;
    sha1?: (path: string) => Promise<string>;
}

async function sha1OnDisk(file: string): Promise<string> {
    return snesRomSha1(file, (await fs.promises.stat(file)).size);
}

function snesImage(
    platform: Platform<SnesImage>,
    rom: SnesRom,
    file: string,
    files: Required<SnesFiles>,
): SnesImage {
    const buildId = snesBuildId(rom);
    return {
        platform,
        rom,
        path: file,
        buildId,
        sha1: () => files.sha1(file),
        withRamAnchor: () => {
            throw new Error(
                `${path.basename(file)}: a Super Nintendo game's memory is found through the emulator's own table of it, so a RAM anchor isn't read`,
            );
        },
        /* cartridges with no title share one id: another of them says nothing of this game */
        unverifiedRevision: verified =>
            rom.title === UNTITLED
                ? null
                : unverifiedDiscRevision(snesGameId(rom), buildId, verified),
        attach: (mem, commandLine, search) => snesMemoryOf(mem, rom, commandLine, search),
    };
}

/** The Super Nintendo, reading cartridge files through `files` (the file system by default). */
export function createSnesPlatform(files: SnesFiles = {}): Platform<SnesImage> {
    const reads: Required<SnesFiles> = {
        readHead: files.readHead ?? readFileStart,
        sha1: files.sha1 ?? sha1OnDisk,
    };
    const platform: Platform<SnesImage> = {
        id: 'snes',
        label: 'Super Nintendo',
        emulatorPrograms: [RETROARCH_PROGRAM, /^snes9x(?:-gtk|-x64)?(?:\.exe)?$/i],
        identify: args => {
            for (const arg of args) {
                if (!ROM_FILE.test(arg)) continue;
                let rom: SnesRom | null;
                try {
                    const head = reads.readHead(arg, SNES_HEAD_BYTES);
                    rom = head ? readSnesRom(head) : null;
                } catch (e) {
                    /* by the file's name: Node's message carries the player's folders */
                    const why =
                        e instanceof Error && 'code' in e && typeof e.code === 'string'
                            ? e.code
                            : e instanceof Error
                              ? e.message
                              : String(e);
                    throw new Error(
                        `a Super Nintendo cartridge on the command line couldn't be read: ${why} (${path.basename(arg)})`,
                        { cause: e },
                    );
                }
                if (rom) return snesImage(platform, rom, arg, reads);
            }
            return null;
        },
        ownsBuildId: id => SNES_BUILD_ID.test(id),
    };
    return platform;
}

export const snesPlatform = createSnesPlatform();
