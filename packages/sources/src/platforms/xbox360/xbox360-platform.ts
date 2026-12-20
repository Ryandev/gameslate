import createDebug from 'debug';
import { fileSha1 } from '../common/file-sha1.js';
import { readFileAt } from '../common/file-start.js';
import type { ConsoleImage, Platform } from '../platform.js';
import { readXbox360Disc, XBOX360_BUILD_ID, xbox360BuildId } from './xbox360-disc.js';
import { xbox360MemoryOf } from './xbox360-memory.js';
import { xexVersionText, type Xex } from './xex.js';
import { guard } from '@gameslate/sdk';

/*
 * The Xbox 360 behind the Platform interface, in Xenia's Windows build under Wine/Proton
 * (EmuDeck's Xenia Canary, under deploy/xbox360-gameslate). Which process: Xenia itself, whose
 * command line starts with its executable; the shells and Proton's launchers above it carry the
 * disc's path too and are never taken for it. Which game: the disc image after it, by its
 * `default.xex`'s header. Its memory: xbox360-memory.ts. Only whole disc images (`.iso`) are read:
 * Xenia's other forms (a folder of extracted files, GOD/STFS containers) would need their own
 * readers for the executable and the sha1.
 */

const log = createDebug('gameslate:xbox360');

const DISC_IMAGE = /\.iso$/i;
/** Xenia's executables, as Wine shows them in a command line (`Z:\…\xenia_canary.exe`). */
export const XENIA_EXE = /^xenia(?:_canary)?\.exe$/i;
/* a disc Xenia was given by its Windows path (`Z:\…`), which the daemon can't open as it is */
const WINDOWS_PATH = /[A-Za-z]:\\/;

const reasonOf = (e: unknown) =>
    e instanceof Error && 'code' in e && typeof e.code === 'string'
        ? e.code
        : e instanceof Error
          ? e.message
          : String(e);

/* a Windows or Unix path's last part */
export const baseNameOf = (arg: string) => arg.split(/[\\/]/).pop() ?? '';

/** An Xbox 360 game Xenia runs: its executable's header, and the disc image it was read from. */
export interface Xbox360Image extends ConsoleImage {
    readonly platform: Platform<Xbox360Image>;
    readonly xex: Xex;
}

/** How the platform reads disc images: replaced in tests. */
export interface Xbox360Files {
    /** `length` bytes of the file from `offset` (fewer past its end); null when it isn't there
     * (or is a folder); throws when it can't be read */
    readAt?: (path: string, offset: number, length: number) => Uint8Array | null;
    sha1?: (path: string) => Promise<string>;
}

function xbox360Image(
    platform: Platform<Xbox360Image>,
    xex: Xex,
    file: string,
    files: Required<Xbox360Files>,
): Xbox360Image {
    const buildId = xbox360BuildId(xex);
    return {
        platform,
        xex,
        path: file,
        buildId,
        /* the whole image: the executable's header names the game, the sha1 covers the rest */
        sha1: () => files.sha1(file),
        withRamAnchor: () => {
            throw new Error(
                `${baseNameOf(file)}: an Xbox 360 game's memory is found by Xenia's layout and its executable, so a RAM anchor isn't read`,
            );
        },
        /* a title a plugin knows from another disc is a disc it hasn't verified */
        unverifiedRevision: verified =>
            verified.some(id => id.startsWith(`${xex.titleId}.`))
                ? `${xex.titleId} (buildId ${buildId} not in verified offset table)`
                : null,
        attach: (mem, commandLine, search) => xbox360MemoryOf(mem, xex, commandLine, search),
    };
}

/** The Xbox 360, reading disc images through `files` (the file system by default). */
export function createXbox360Platform(files: Xbox360Files = {}): Platform<Xbox360Image> {
    const reads: Required<Xbox360Files> = {
        readAt: files.readAt ?? readFileAt,
        sha1: files.sha1 ?? (p => fileSha1(p)),
    };
    /* the build id last said for each image: identify runs on every scan */
    const logged = new Map<string, string>();
    const platform: Platform<Xbox360Image> = {
        id: 'xbox360',
        label: 'Xbox 360',
        emulatorPrograms: [XENIA_EXE],
        launcherHint: 'for Xenia (EmuDeck), use ~/.local/bin/xbox360-gameslate',
        identify: args => {
            const [program, ...rest] = args;
            /* Xenia's own command line, or the image alone, as drive's tools name one (`drive
             * sha1`): no process runs a disc image as its program */
            const alone = rest.length === 0 && program !== undefined && DISC_IMAGE.test(program);
            if (!alone && (program === undefined || !XENIA_EXE.test(baseNameOf(program))))
                return null;
            for (const arg of alone ? args : rest) {
                if (!DISC_IMAGE.test(arg)) continue;
                let xex: Xex | null;
                try {
                    /* Xenia's own disc: one that isn't there is said, never taken for no game */
                    guard(
                        !WINDOWS_PATH.test(arg),
                        'it was given by its Windows path, which is not read yet',
                    );
                    guard(reads.readAt(arg, 0, 1) !== null, "it isn't there");
                    xex = readXbox360Disc((offset, length) => {
                        const bytes = reads.readAt(arg, offset, length);
                        guard(bytes, 'it went away while it was read');
                        return bytes;
                    });
                } catch (e) {
                    /* a disc that's there but can't be read is said to the player, not taken for
                     * "not a game"; by its file's name, as Node's message carries the whole path
                     * and with it the player's folders */
                    throw new Error(
                        `an Xbox 360 disc on the command line couldn't be read: ${reasonOf(e)} (${baseNameOf(arg)})`,
                        { cause: e },
                    );
                }
                if (!xex) continue;
                const image = xbox360Image(platform, xex, arg, reads);
                if (logged.get(arg) !== image.buildId) {
                    logged.set(arg, image.buildId);
                    log(
                        '%s on the command line (version %s, disc %d of %d)',
                        image.buildId,
                        xexVersionText(xex.version),
                        xex.discNumber,
                        xex.discCount,
                    );
                }
                return image;
            }
            return null;
        },
        ownsBuildId: id => XBOX360_BUILD_ID.test(id),
    };
    return platform;
}

export const xbox360Platform = createXbox360Platform();
