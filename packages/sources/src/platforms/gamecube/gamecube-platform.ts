import path from 'node:path';
import createDebug from 'debug';
import { fileSha1 } from '../common/file-sha1.js';
import { unverifiedDiscRevision } from '../common/disc-revision.js';
import { readFileStart } from '../common/file-start.js';
import type { ConsoleImage, Platform } from '../platform.js';
import {
    GAMECUBE_BUILD_ID,
    GAMECUBE_HEADER_BYTES,
    gameCubeBuildId,
    readGameCubeDisc,
    type GameCubeDisc,
} from './gamecube-disc.js';
import { DOLPHIN_RAM_OBJECT, gameCubeMemoryOf } from './gamecube-memory.js';
import { RETROARCH_PROGRAM } from '../common/emulator-programs.js';

/*
 * The GameCube behind the Platform interface, in RetroArch's Dolphin core (ChimeraOS's
 * /usr/bin/ngc, under deploy/ngc-gameslate). Which game: the disc image on the command line, by
 * its header's game id and revision. Its memory: gamecube-memory.ts. Only whole images are read
 * (`.iso`, `.gcm`): Dolphin's compressed forms (`.rvz`, `.gcz`, `.ciso`) would need their own
 * readers for the header and the sha1. Standalone Dolphin (the Flatpak) names its memory object
 * the same way, but inside its own /dev/shm; it is read through the launch wrapper (#193,
 * 2026-12-27).
 */

const log = createDebug('gameslate:gamecube');

const DISC_IMAGE = /\.(iso|gcm)$/i;

const reasonOf = (e: unknown) =>
    e instanceof Error && 'code' in e && typeof e.code === 'string'
        ? e.code
        : e instanceof Error
          ? e.message
          : String(e);

/** A GameCube game an emulator runs: its disc's header, and the image it was read from. */
export interface GameCubeImage extends ConsoleImage {
    readonly platform: Platform<GameCubeImage>;
    readonly disc: GameCubeDisc;
}

/** How the platform reads disc images: replaced in tests. */
export interface GameCubeFiles {
    /** the file's first `length` bytes (fewer when it's shorter); null when it isn't there (or is
     * a folder); throws when it can't be read */
    readHead?: (path: string, length: number) => Uint8Array | null;
    sha1?: (path: string) => Promise<string>;
}

function gameCubeImage(
    platform: Platform<GameCubeImage>,
    disc: GameCubeDisc,
    file: string,
    files: Required<GameCubeFiles>,
): GameCubeImage {
    const buildId = gameCubeBuildId(disc);
    return {
        platform,
        disc,
        path: file,
        buildId,
        /* the whole image: the header names the code's revision, the sha1 covers the rest (the
         * game's data files, a patched or trimmed image) */
        sha1: () => files.sha1(file),
        withRamAnchor: () => {
            throw new Error(
                `${path.basename(file)}: a GameCube game's memory is found by Dolphin's name for it, so a RAM anchor isn't read`,
            );
        },
        unverifiedRevision: verified => unverifiedDiscRevision(disc.gameId, buildId, verified),
        attach: (mem, commandLine, search) => gameCubeMemoryOf(mem, disc, commandLine, search),
    };
}

/** The GameCube, reading disc images through `files` (the file system by default). */
export function createGameCubePlatform(files: GameCubeFiles = {}): Platform<GameCubeImage> {
    const reads: Required<GameCubeFiles> = {
        readHead: files.readHead ?? readFileStart,
        sha1: files.sha1 ?? (p => fileSha1(p)),
    };
    /* the build id last said for each image: identify runs on every scan */
    const logged = new Map<string, string>();
    const platform: Platform<GameCubeImage> = {
        id: 'gamecube',
        label: 'GameCube',
        emulatorPrograms: [RETROARCH_PROGRAM, /^dolphin(?:-emu)?(?:-nogui)?(?:\.exe)?$/i],
        launcherHint: "for ChimeraOS's GameCube launcher, use ~/.local/bin/ngc-gameslate",
        identify: args => {
            for (const arg of args) {
                if (!DISC_IMAGE.test(arg)) continue;
                let disc: GameCubeDisc | null;
                try {
                    const head = reads.readHead(arg, GAMECUBE_HEADER_BYTES);
                    disc = head ? readGameCubeDisc(head) : null;
                } catch (e) {
                    /* a disc that's there but can't be read is said to the player, not taken for
                     * "not a game"; by its file's name and the error's code, as Node's message
                     * carries the whole path and with it the player's folders */
                    throw new Error(
                        `a GameCube disc on the command line couldn't be read: ${reasonOf(e)} (${path.basename(arg)})`,
                        { cause: e },
                    );
                }
                if (!disc) continue;
                const image = gameCubeImage(platform, disc, arg, reads);
                if (logged.get(arg) !== image.buildId) {
                    logged.set(arg, image.buildId);
                    log('%s on the command line (disc %d)', image.buildId, disc.discNumber + 1);
                }
                return image;
            }
            return null;
        },
        ownsBuildId: id => GAMECUBE_BUILD_ID.test(id),
        ramObject: DOLPHIN_RAM_OBJECT,
    };
    return platform;
}

export const gameCubePlatform = createGameCubePlatform();
