import path from 'node:path';
import createDebug from 'debug';
import { currentOs } from '../../os/current.js';
import { processesOf } from '../../os/os.js';
import { fileSha1 } from '../common/file-sha1.js';
import { readFileStart } from '../common/file-start.js';
import type { ConsoleImage, Platform } from '../platform.js';
import {
    MAX_SFO_BYTES,
    parseParamSfo,
    PS3_BUILD_ID,
    ps3BuildId,
    ps3TitleOf,
    type Ps3Title,
} from './param-sfo.js';
import { ps3MemoryOf } from './ps3-memory.js';
import { parseEnviron, rpcs3ConfigDir, rpcs3Hdd0 } from './rpcs3-folders.js';
import { guard } from '@gameslate/sdk';

/*
 * The PlayStation 3 behind the Platform interface, in RPCS3 (#34). Which game: the executable
 * RPCS3 was started with (`rpcs3 --no-gui <game>/PS3_GAME/USRDIR/EBOOT.BIN`, as
 * deploy/ps3-gameslate starts it, or an installed game's `<TITLE_ID>/USRDIR/EBOOT.BIN`) and the
 * PARAM.SFO beside its USRDIR, which names its title id. The id is read from the file, not from
 * memory: RPCS3's heap holds about 136 copies of it. Its memory: ps3-memory.ts.
 */

const log = createDebug('gameslate:ps3');

/* RPCS3 by its program name: the Windows exe, or on Linux the AppImage, plain (`rpcs3.AppImage`,
 * as the process is named) or as RPCS3 publishes it with a version and platform tail
 * (`rpcs3-v0.0.34-17240-d5b1f54a_linux64.AppImage`). A wrapper (`AppRun.wrapped`) is not matched:
 * any AppImage may use it (#888). */
const RPCS3_PROGRAM = /^rpcs3(?:\.exe|\.AppImage)?$|^rpcs3-v\d[\w.-]*_linux64\.AppImage$/i;

const EBOOT = /^EBOOT\.BIN$/i;
const USRDIR = /^USRDIR$/i;
const SFO_NAME = 'PARAM.SFO';
/* An EBOOT.BIN is a signed executable (SELF: "SCE\0"), or a plain ELF where it was decrypted. */
const EXECUTABLE_MAGICS = [
    Uint8Array.of(0x53, 0x43, 0x45, 0x00),
    Uint8Array.of(0x7f, 0x45, 0x4c, 0x46),
];
const MAGIC_BYTES = 4;
/* a vfs.yml is a few hundred bytes */
const MAX_VFS_BYTES = 64 * 1024;

/** A PlayStation 3 game RPCS3 runs: its title, and the executable it was started with. */
export interface Ps3Image extends ConsoleImage {
    readonly platform: Platform<Ps3Image>;
    readonly title: Ps3Title;
}

/** How the platform reads a game's files: replaced in tests. */
export interface Ps3Files {
    /** the file's bytes; null when it isn't there (or is a folder); throws when it can't be read */
    readSfo?: (path: string) => Uint8Array | null;
    /** the file's first `length` bytes (fewer when it's shorter); null and throws as readSfo */
    readHead?: (path: string, length: number) => Uint8Array | null;
    /** RPCS3's dev_hdd0 folder, where updates are installed, for its settings folder */
    hdd0?: (configDir: string) => string;
    /** /proc/<pid>/environ's text: the environment RPCS3 runs with; throws when it can't be read */
    readEnviron?: (pid: number) => string;
    sha1?: (path: string) => Promise<string>;
}

/* RPCS3's dev_hdd0 for each settings folder, read once: it changes only when the player moves it */
function hdd0FromSettings(): (configDir: string) => string {
    const known = new Map<string, string>();
    return configDir => {
        const seen = known.get(configDir);
        if (seen !== undefined) return seen;
        const vfs = readFileStart(path.join(configDir, 'vfs.yml'), MAX_VFS_BYTES + 1);
        guard(!vfs || vfs.length <= MAX_VFS_BYTES, `RPCS3's vfs.yml is too big to be one`);
        const hdd0 = rpcs3Hdd0(configDir, vfs ? new TextDecoder().decode(vfs) : null);
        known.set(configDir, hdd0);
        return hdd0;
    };
}

const reasonOf = (e: unknown) =>
    e instanceof Error && 'code' in e && typeof e.code === 'string'
        ? e.code
        : e instanceof Error
          ? e.message
          : String(e);

const readEnvironFile = (pid: number) => processesOf(currentOs()).environment(pid);

function readSfoFile(filePath: string): Uint8Array | null {
    const bytes = readFileStart(filePath, MAX_SFO_BYTES + 1);
    guard(
        !bytes || bytes.length <= MAX_SFO_BYTES,
        `${path.basename(filePath)} is more than ${MAX_SFO_BYTES} bytes`,
    );
    return bytes;
}

const isExecutable = (head: Uint8Array) =>
    EXECUTABLE_MAGICS.some(magic => magic.every((b, i) => head[i] === b));

/** The executable on the command line and the PARAM.SFO that goes with it; null when there's none. */
export function ps3GameFiles(args: readonly string[]): { eboot: string; sfo: string } | null {
    for (const arg of args) {
        const usrdir = path.dirname(arg);
        if (!EBOOT.test(path.basename(arg)) || !USRDIR.test(path.basename(usrdir))) continue;
        return { eboot: arg, sfo: path.join(path.dirname(usrdir), SFO_NAME) };
    }
    return null;
}

function ps3Image(
    platform: Platform<Ps3Image>,
    title: Ps3Title,
    eboot: string,
    files: Required<Ps3Files>,
): Ps3Image {
    const buildId = ps3BuildId(title);
    return {
        platform,
        title,
        path: eboot,
        buildId,
        /* the executable RPCS3 boots; its PARAM.SFO is in the build id */
        sha1: () => files.sha1(eboot),
        withRamAnchor: () => {
            throw new Error(
                `${path.basename(eboot)}: a PS3 game's memory is found by its executable's header, so a RAM anchor isn't read`,
            );
        },
        /* a title id a plugin knows at another version is a revision it hasn't verified */
        unverifiedRevision: verified =>
            verified.some(id => id.startsWith(`${title.titleId}.`))
                ? `${title.titleId} (buildId ${buildId} not in verified offset table)`
                : null,
        attach: (mem, commandLine, search) => ps3MemoryOf(mem, buildId, commandLine, search),
    };
}

/*
 * RPCS3 boots an installed update's executable (dev_hdd0/game/<TITLE_ID>/USRDIR/EBOOT.BIN)
 * instead of the disc's, so the disc's PARAM.SFO and EBOOT.BIN would name a version that isn't
 * running: until updates are identified, a game with one is refused, never read as the disc.
 */
function refuseUpdated(
    title: Ps3Title,
    eboot: string,
    files: Required<Ps3Files>,
    pid: number | undefined,
): void {
    const installed = path.join(files.hdd0(configDirOf(pid, files)), 'game', title.titleId);
    if (!path.relative(installed, eboot).startsWith('..')) return;
    if (files.readSfo(path.join(installed, SFO_NAME)) === null) return;
    throw new Error(
        `${title.titleId} has an update installed in RPCS3, which runs the update's executable: GameSlate doesn't identify an updated PS3 game yet, so it isn't read`,
    );
}

/*
 * The settings folder of the RPCS3 running as `pid`, from its own environment: a headless run's
 * RPCS3 (ps3-gameslate) has its profile's XDG_CONFIG_HOME, and so its own dev_hdd0. With no
 * process (a file named alone, as `drive sha1` does), the RPCS3 this user would start.
 */
function configDirOf(pid: number | undefined, files: Required<Ps3Files>): string {
    if (pid === undefined) return rpcs3ConfigDir(process.env);
    let environ: string;
    try {
        environ = files.readEnviron(pid);
    } catch (e) {
        throw new Error(
            `RPCS3's environment couldn't be read, so where its updates are installed isn't known: ${reasonOf(e)}`,
            { cause: e },
        );
    }
    return rpcs3ConfigDir(parseEnviron(environ));
}

/** The PlayStation 3, reading a game's files through `files` (the file system by default). */
export function createPs3Platform(files: Ps3Files = {}): Platform<Ps3Image> {
    const reads: Required<Ps3Files> = {
        readSfo: files.readSfo ?? readSfoFile,
        readHead: files.readHead ?? readFileStart,
        hdd0: files.hdd0 ?? hdd0FromSettings(),
        readEnviron: files.readEnviron ?? readEnvironFile,
        sha1: files.sha1 ?? (p => fileSha1(p)),
    };
    /* the build id last said for each executable: identify runs on every scan */
    const logged = new Map<string, string>();
    const platform: Platform<Ps3Image> = {
        id: 'ps3',
        label: 'PlayStation 3',
        emulatorPrograms: [RPCS3_PROGRAM],
        launcherHint: 'for RPCS3, use ~/.local/bin/ps3-gameslate <game folder>',
        identify: (args, pid) => {
            const game = ps3GameFiles(args);
            if (!game) return null;
            let title: Ps3Title;
            try {
                const head = reads.readHead(game.eboot, MAGIC_BYTES);
                if (!head || !isExecutable(head)) return null;
                const sfo = reads.readSfo(game.sfo);
                if (!sfo) return null;
                title = ps3TitleOf(parseParamSfo(sfo));
            } catch (e) {
                /* a game whose files are there but can't be read is said to the player, not
                 * taken for "not a game" */
                throw new Error(
                    `a PlayStation 3 game's files couldn't be read: ${e instanceof Error ? e.message : String(e)}`,
                    { cause: e },
                );
            }
            refuseUpdated(title, game.eboot, reads, pid);
            const image = ps3Image(platform, title, game.eboot, reads);
            if (logged.get(game.eboot) !== image.buildId) {
                logged.set(game.eboot, image.buildId);
                /* the title as the file has it, quoted: no line breaks or escapes in the log */
                log('%s (%s) on the command line', image.buildId, JSON.stringify(title.title));
            }
            return image;
        },
        ownsBuildId: id => PS3_BUILD_ID.test(id),
    };
    return platform;
}

export const ps3Platform = createPs3Platform();
