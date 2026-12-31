import type { N64RamAnchor } from '@mabelguide/sdk/plugin';
import type { ConsoleMemory, ProcessMemory } from './common/console-memory.js';
import type { NetcmdMemory, OpenTry } from './common/netcmd-memory.js';
import type { RamSearch } from './common/ram-locator.js';
import { dreamcastPlatform } from './dreamcast/dreamcast-platform.js';
import { gameCubePlatform } from './gamecube/gamecube-platform.js';
import { n64Platform } from './n64/n64-platform.js';
import { ps3Platform } from './ps3/ps3-platform.js';
import { psxPlatform } from './psx/psx-platform.js';
import { snesPlatform } from './snes/snes-platform.js';
import { xbox360Platform } from './xbox360/xbox360-platform.js';

/*
 * The consoles Mabel reads inside an emulator (docs/platforms.md). Each lives in its own
 * folder, imports only common/, the generic sources and the sdk, and is reached by shared code
 * only through this interface: the daemon loops over PLATFORMS and never names a console.
 */

/** A game an emulator was started with, as its platform read it from the command line. */
export interface ConsoleImage {
    /** the platform that read it */
    readonly platform: Platform;
    /** the build id plugins verify (the platform's own form: "CZLE.2", "SLUS-01041.a1b2c3d4") */
    readonly buildId: string;
    /** The serial read from the disc itself ("SLES-01041"), for a console whose discs have one the
     * plugins list by (DISC-24); absent where the platform gives none. Never taken from a file name. */
    readonly discSerial?: string;
    /** the file it was read from */
    readonly path: string;
    /** The other files its sha1 covers, when that isn't `path` alone (a Dreamcast disc's later
     * data tracks): the hash cache stamps them with `path`, so a change to any is hashed again. */
    readonly otherFiles?: readonly string[];
    /** The sha1 its plugins pin it by (SETTINGS-49), in the platform's own form (an N64 ROM's in
     * big-endian byte order, a disc's data track), read as a stream. Rejects, naming the file,
     * when it can't be hashed. */
    sha1(): Promise<string>;
    /** The image with the code its plugin names as staying in RAM (BuildSupport.ramAnchor),
     * read from its file. Throws, naming the file, when it hasn't those bytes: the anchor was
     * declared for this build, so a search without it would never find the game. */
    withRamAnchor(anchor: N64RamAnchor): this;
    /** Why no plugin reads it when one verifies another build of the same game; null when no
     * plugin knows the game (an emulator runs many games, and those stay quiet). */
    unverifiedRevision(verifiedBuildIds: readonly string[]): string | null;
    /** The console's RAM inside the emulator process, as the plugin reads it (console addresses),
     * or null while the search is pending or the game hasn't booted: callers retry. Throws (naming
     * why) when the RAM can't be pinned: in several places, or not found after RAM_NOT_FOUND_MS. */
    attach(
        mem: ProcessMemory,
        commandLine: readonly string[],
        search: RamSearch,
    ): ConsoleMemory | null;
    /** The console's RAM through RetroArch's network commands on this machine
     * (docs/specs/netcmd.md), or null while RAM doesn't hold this game. Throws when RetroArch's
     * core gives no RAM. Absent for a console not read that way. */
    attachOverNetcmd?(open: OpenTry): Promise<NetcmdMemory | null>;
}

/** A shared-memory object an emulator keeps a console's RAM in, at its start. */
export interface RamObject {
    /** its path as a link to it in /proc shows it, "(deleted)" once unlinked */
    readonly name: RegExp;
    /** for messages: "/dev/shm/dcnzorz_mem" */
    readonly label: string;
    /** the console's RAM: the object's first bytes */
    readonly bytes: number;
}

/** A console Mabel reads inside an emulator, and the kind of image it reads. */
export interface Platform<I extends ConsoleImage = ConsoleImage> {
    /** short and stable: "n64", "psx", "ps3", "gamecube", "dreamcast", "xbox360", "snes" (also its folder under platforms/) */
    readonly id: string;
    /** for notices: "Nintendo 64" */
    readonly label: string;
    /** how to run this console's games through Mabel without Steam, for the player's
     * notice ("for ChimeraOS's N64 launcher, use ~/.local/bin/n64-mabel") */
    readonly launcherHint?: string;
    /** The base names of the emulator programs this console is read inside (RetroArch, RPCS3,
     * `xenia_canary.exe`). A plugin's `program` pin never takes one: the emulator is read only
     * through this platform's view of its game (#35). */
    readonly emulatorPrograms?: readonly RegExp[];
    /** The form of this console's build ids (`CZLE.2`, `SLUS-01041.3d7086f2`): how a plugin's image
     * build is told to be this console's (SETTINGS-887). Exactly one console's form fits an id.
     * Optional only for a test's fake console: `platforms.test.ts` requires every real one to
     * have it. */
    readonly buildIdForm?: RegExp;
    /** The emulator program names Windows opens to read this console, each one `EMULATOR_EXECUTABLES`
     * accepts; absent when the console isn't read on Windows (SETTINGS-887, 888). */
    readonly windowsEmulators?: readonly string[];
    /** The game an emulator was started with, from its arguments (paths resolved against its
     * working directory); null when none is this platform's. Throws, naming what couldn't be
     * read, when a file is there but can't be read. `pid` is the emulator's process when one is
     * running (its settings may say what runs, as RPCS3's installed updates do); a file named
     * alone has none. */
    identify(args: readonly string[], pid?: number): I | null;
    /** where the emulator keeps the console's RAM, when it's a named shared-memory object
     * (`mabel drive ram` dumps it through the emulator's open fd, with no ptrace) */
    readonly ramObject?: RamObject;
}

/** Every console, in the order a command line is tried against them. */
export const PLATFORMS: readonly Platform[] = [
    n64Platform,
    psxPlatform,
    ps3Platform,
    gameCubePlatform,
    dreamcastPlatform,
    xbox360Platform,
    snesPlatform,
];
