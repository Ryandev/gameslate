import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encodePng, PLATFORMS, type ConsoleMemory } from '@gameslate/sources';
import { findViCurr, readScreen } from '@gameslate/sources/consoles/n64';
import { attachConsole, peekValue } from './common/console-attach.js';
import { n64Screen } from './n64/n64-screen.js';
import { readBk2 } from './n64/bk2.js';
import { attractMovie } from './n64/attract.js';
import { pressHold } from './n64/boot-steps.js';
import { type TasInput, planAlteredTas, refusePressesOff, tasInput } from './n64/altered-run.js';
import { movieForBizhawk } from './n64/bk2-settings.js';
import { convertM64 } from './n64/m64-run.js';
import { N64_SEARCH_FLAGS, N64_SERIES, runCodes } from './n64/codes-run.js';
import { PSX_SEARCH_FLAGS, PSX_SERIES, runPsxCodes } from './psx/psx-codes.js';
import { runPsxAttract } from './psx/psx-retroarch.js';
import { runPsxTas } from './psx/psx-tas.js';
import {
    driveConsole,
    imagePinOf,
    platformOfGame,
    searchSeries,
    tasOfGame,
    type DriveConsole,
} from './drive-consoles.js';
import { bizhawkVersionFlag, bizhawkVersionFor, movieOrigin, parseWatch } from './n64/bizhawk.js';
import { type BizhawkHost, runBizhawkTas, windowsBizhawkHost } from './n64/bizhawk-run.js';
import { collectBizhawkRun } from './n64/bizhawk-collect.js';
import { portOf, retroArchCommand } from './common/retroarch-command.js';
import { padInput, pressPad } from './common/retroarch-pad.js';
import { bizhawkSnapshotRoot, sha1 } from './n64/tas-run.js';
import { retroArchPlan, tasInRetroArch } from './n64/retroarch-tas.js';
import { X11Keyboard } from './common/x11-input.js';
import { headless } from './headless.js';
import { ramCommand } from './common/ram-dump.js';
import { USAGE, helpFor } from './usage.js';

/*
 * `gameslate drive …`: what an agent needs to verify a plugin against a running emulator
 * without a person (docs/emulator-driving.md). Freeze and resume the emulator, read the screen
 * the game drew (the N64's, from RDRAM), read guest values, and press keys in its window. Each
 * console's tooling is in its folder (n64/, psx/); what they share in common/.
 */

/* runs `read` with the emulator stopped, so the frame and values are one moment */
function frozen<T>(pid: number, read: () => T): T {
    process.kill(pid, 'SIGSTOP');
    try {
        return read();
    } finally {
        process.kill(pid, 'SIGCONT');
    }
}

/** One value: `0x8011acb4:2` (size 1, 2 or 4; read signed, in the console's byte order). */
export function parsePeek(spec: string): { address: bigint; size: 1 | 2 | 4 } {
    const m = /^0x([0-9a-fA-F]{1,8}):([124])$/.exec(spec);
    if (!m?.[1] || !m[2]) throw new Error(`"${spec}" isn't 0x<address>:<1|2|4>`);
    const size = Number(m[2]);
    return { address: BigInt(`0x${m[1]}`), size: size === 1 ? 1 : size === 2 ? 2 : 4 };
}

function peek(memory: ConsoleMemory, spec: string): number {
    const { address, size } = parsePeek(spec);
    const buf = memory.read(address, size);
    if (!buf) throw new Error(`can't read ${spec}`);
    return peekValue(buf, size, memory.byteOrder);
}

const DEFAULT_HOLD_MS = 100;

/* Keys and their hold times, in order: `Return 120 Up` */
function pressesOf(args: readonly string[]): Array<{ key: string; holdMs: number }> {
    const presses: Array<{ key: string; holdMs: number }> = [];
    for (let i = 0; i < args.length; i++) {
        const hold = Number(args[i + 1]);
        presses.push({
            key: args[i] ?? '',
            holdMs: Number.isFinite(hold) ? hold : DEFAULT_HOLD_MS,
        });
        if (Number.isFinite(hold)) i++;
    }
    return presses;
}

async function press(all: readonly string[]): Promise<void> {
    const pid = all[0] === '--pid' ? Number(all[1]) : null;
    const presses = pressesOf(pid === null ? all : all.slice(2));
    /* the network pad needs no window, so the keyboard opens only for real keys */
    const keys = presses.filter(p => padInput(p.key) === null);
    const keyboard = keys.length > 0 ? await X11Keyboard.open() : null;
    try {
        if (keyboard && pid !== null) await keyboard.focusProcess(pid);
        for (const { key, holdMs } of presses) {
            const pad = padInput(key);
            if (pad !== null) await pressPad(pad, holdMs);
            else await keyboard?.press(key, holdMs);
        }
    } finally {
        keyboard?.close();
    }
}

/** `--name value` pairs out of args; the rest in order. */
export function splitFlags(args: readonly string[]): {
    flags: Map<string, string>;
    rest: string[];
} {
    const flags = new Map<string, string>();
    const rest: string[] = [];
    for (let i = 0; i < args.length; i++) {
        const arg = args[i] ?? '';
        if (arg.startsWith('--')) {
            const value = args[i + 1];
            if (value === undefined) throw new Error(`${arg} needs a value`);
            flags.set(arg.slice(2), value);
            i++;
        } else rest.push(arg);
    }
    return { flags, rest };
}

/* a 100% N64 run is ~80k frames; BizHawk replays it unthrottled in well under this */
const BIZHAWK_TIMEOUT_MS = 2 * 60 * 60 * 1000;

export function resumeFrame(flag: string | undefined): number | undefined {
    if (flag === undefined) return undefined;
    if (!/^[1-9]\d*$/.test(flag)) throw new Error(`--resume ${flag} isn't a frame`);
    return Number(flag);
}

export function collectRunId(flag: string | undefined): string | undefined {
    if (flag === undefined) return undefined;
    /* a run's folder is named by its start time (bizhawk-run.ts); nothing else reaches outside runs\ */
    if (!/^\d+$/.test(flag)) throw new Error(`--collect ${flag} isn't a run id`);
    return flag;
}

/** The copy of the movie `--video` and `--cpu` ask for, or undefined to replay it as it is. */
export function bizhawkMovieCopy(
    movieFile: Buffer,
    flags: ReadonlyMap<string, string>,
): Buffer | undefined {
    return movieForBizhawk(movieFile, { video: flags.get('video'), cpu: flags.get('cpu') });
}

/** `tas … --emulator bizhawk`: a replay, or with `--collect` the filing of an earlier one. */
export async function tasInBizhawk(
    run: {
        moviePath: string;
        movieFile: Buffer;
        header: ReadonlyMap<string, string>;
        rom: string;
        romSha1: string;
        targets: number[];
        flags: ReadonlyMap<string, string>;
        /** buttons held on top of the movie's input, and windows of it blanked (press.ts) */
        input?: TasInput;
        log: (line: string) => void;
    },
    host: BizhawkHost = windowsBizhawkHost,
): Promise<number> {
    const origin = movieOrigin(run.header);
    const bizhawkVersion =
        bizhawkVersionFlag(run.flags.get('bizhawk')) ?? bizhawkVersionFor(origin.version);
    const resumeFrom = resumeFrame(run.flags.get('resume'));
    const { played, pokes, snapshotDir, resumeDir, targets } = planAlteredTas({
        movieFile: run.movieFile,
        unpressed: bizhawkMovieCopy(run.movieFile, run.flags),
        flags: run.flags,
        presses: run.input?.presses ?? [],
        quiets: run.input?.quiets ?? [],
        rootFor: movieSha1 => bizhawkSnapshotRoot(run.romSha1, movieSha1, bizhawkVersion),
        targets: run.targets,
        resumeFrom,
        read: readText,
    });
    const copyDir = played && fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-movie-'));
    try {
        const moviePath = copyDir ? path.join(copyDir, 'movie.bk2') : run.moviePath;
        if (played) fs.writeFileSync(moviePath, played);
        const runId = collectRunId(run.flags.get('collect'));
        const snaps = runId
            ? await collectBizhawkRun({ host, runId, snapshotDir, resumeFrom })
            : await runBizhawkTas({
                  bizhawkVersion,
                  host,
                  header: run.header,
                  moviePath,
                  rom: run.rom,
                  frames: targets,
                  watches: (run.flags.get('watch') ?? '')
                      .split(',')
                      .filter(w => w !== '')
                      .map(parseWatch),
                  snapshotDir,
                  resumeFrom,
                  resumeDir,
                  pokes,
                  log: run.log,
                  timeoutMs: BIZHAWK_TIMEOUT_MS,
              });
        for (const [frame, dir] of snaps) process.stdout.write(`${frame}\t${dir}\n`);
    } finally {
        if (copyDir) fs.rmSync(copyDir, { recursive: true, force: true });
    }
    return 0;
}

/** `attract <game> <frames>`: the console that reads the game runs it idle (its attract). */
async function attract(args: readonly string[]): Promise<number> {
    const { flags, rest } = splitFlags(args);
    const [game, length] = rest;
    if (rest.length !== 2 || !game || !length) return usage();
    const log = (line: string) => process.stderr.write(`${line}\n`);
    /* a missing file says so (ENOENT), not "no console reads it" */
    fs.accessSync(game, fs.constants.R_OK);
    const id = platformOfGame(game, PLATFORMS);
    if (id === undefined) throw new Error(`${game} isn't a game any console here reads`);
    const run = driveConsole(CONSOLES, id, 'run attract demos on').attract;
    if (!run) throw new Error(`drive can't run attract demos on ${id} yet`);
    return run({ game, length, flags, log });
}

/**
 * The N64's attract: an idle movie for the ROM, replayed in BizHawk or RetroArch with its
 * snapshots.
 */
async function attractN64({
    game: rom,
    length,
    flags,
    log,
}: Parameters<NonNullable<DriveConsole['attract']>>[0]): Promise<number> {
    const romFile = fs.readFileSync(rom);
    const romSha1 = sha1(romFile);
    const after = resumeFrame(flags.get('resume'));
    const { movieFile, targets, presses, emulator } = attractMovie({
        length,
        rom: romFile,
        romSha1,
        flags,
        after,
        read: file => fs.readFileSync(file),
    });
    /* the frames a recipe pressed on, to line up with the snapshots when adjusting it */
    for (const p of presses) process.stderr.write(`press ${p.button} at frame ${p.frame}\n`);
    if (emulator.emulator === 'retroarch') {
        const { retroarch, core } = emulator;
        const run = { retroarch, core, movieFile, rom, romSha1, targets, flags, log };
        return tasInRetroArch(retroArchPlan({ ...run, read: readText }));
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-attract-'));
    try {
        const moviePath = path.join(dir, 'attract.bk2');
        fs.writeFileSync(moviePath, movieFile);
        return await tasInBizhawk({
            moviePath,
            movieFile,
            header: readBk2(movieFile).header,
            rom,
            romSha1,
            targets,
            flags,
            log,
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** The emulator `drive tas` replays on: RetroArch unless named. */
function tasEmulator(flags: ReadonlyMap<string, string>): string {
    const emulator = flags.get('emulator') ?? 'retroarch';
    /* the RetroArch replay always starts from the movie's first frame */
    if (flags.has('resume') && emulator !== 'bizhawk')
        throw new Error('--resume needs --emulator bizhawk');
    if (flags.has('collect') && emulator !== 'bizhawk')
        throw new Error('--collect needs --emulator bizhawk');
    if (flags.has('video') && emulator !== 'bizhawk')
        throw new Error('--video needs --emulator bizhawk');
    if (flags.has('cpu') && emulator !== 'bizhawk')
        throw new Error('--cpu needs --emulator bizhawk');
    if ((flags.has('poke') || flags.has('poke-file')) && emulator !== 'bizhawk')
        throw new Error('--poke and --poke-file need --emulator bizhawk');
    refusePressesOff(emulator, flags);
    return emulator;
}

/** `tas <movie> <game> <frames>`: the movie replayed by the console that reads the game (the N64's unless another console's reads it). */
async function tas(args: readonly string[]): Promise<number> {
    const { flags, rest } = splitFlags(args);
    const [moviePath, game, frameList] = rest;
    if (!moviePath || !game || !frameList) return usage();
    const replay = tasOfGame(CONSOLES, PLATFORMS, game);
    const log = (line: string) => process.stderr.write(`${line}\n`);
    return replay({ moviePath, game, frameList, flags, log });
}

/** `tas` on an N64 ROM: in RetroArch, or with `--emulator bizhawk` in the movie's own emulator. */
async function tasN64({
    moviePath,
    game: rom,
    frameList,
    flags,
    log,
}: Parameters<NonNullable<DriveConsole['tas']>>[0]): Promise<number> {
    const emulator = tasEmulator(flags);
    const movieFile = fs.readFileSync(moviePath);
    const movie = readBk2(movieFile);
    const romSha1 = sha1(fs.readFileSync(rom));
    const wanted = movie.header.get('SHA1')?.toLowerCase();
    if (wanted !== romSha1)
        throw new Error(`the movie wants a ROM with SHA1 ${wanted}; ${rom} is ${romSha1}`);
    const targets = frameList === '-' ? [] : frameList.split(',').map(Number);
    if (targets.some(f => !Number.isInteger(f) || f <= 0))
        throw new Error(`"${frameList}" isn't a list of frames`);
    if (emulator === 'bizhawk') {
        const input = tasInput(flags, movie.frames.length, file => fs.readFileSync(file));
        for (const p of input.presses) log(`press ${p.button} at ${p.frame}, held ${pressHold(p)}`);
        for (const q of input.quiets) log(`quiet ${q.frame}-${q.through}`);
        return tasInBizhawk({
            moviePath,
            movieFile,
            header: movie.header,
            rom,
            romSha1,
            targets,
            flags,
            input,
            log,
        });
    }
    if (emulator !== 'retroarch') throw new Error(`--emulator ${emulator}: retroarch or bizhawk`);
    const retroarch = flags.get('retroarch');
    const core = flags.get('core');
    if (!retroarch || !core) return usage();
    const run = { retroarch, core, movieFile, rom, romSha1, targets, flags, log };
    return tasInRetroArch(retroArchPlan({ ...run, read: readText }));
}

const readText = (file: string) => fs.readFileSync(file, 'utf8');

async function ra(args: readonly string[]): Promise<number> {
    const { flags, rest } = splitFlags(args);
    if (rest.length === 0) return usage();
    const command = rest.join(' ');
    /* only these answer; waiting on the others would time out */
    const expectReply = /^(VERSION|READ_CORE_MEMORY|READ_CORE_RAM|GET_CONFIG_PARAM)\b/.test(
        command,
    );
    const reply = await retroArchCommand(command, { port: portOf(flags), expectReply });
    if (reply !== null) process.stdout.write(`${reply}\n`);
    return 0;
}

function usage(): number {
    console.error(USAGE);
    return 1;
}

/** `m64 <movie.m64> <rom> --out <movie.bk2>`: a mupen64 movie as a `.bk2`. */
async function m64(args: readonly string[]): Promise<number> {
    const { flags, rest } = splitFlags(args);
    const [movie, rom] = rest;
    return rest.length === 2 && movie && rom ? convertM64(movie, rom, flags) : usage();
}

/** `sha1 <game file>`: the build id and sha1 a plugin's manifest pins the image by, as JSON. */
async function imageSha1(args: readonly string[]): Promise<number> {
    const [file] = args;
    if (!file || args.length !== 1) return usage();
    const pin = await imagePinOf(file, PLATFORMS);
    process.stdout.write(`${JSON.stringify({ ...pin, kind: 'image' })}\n`);
    return 0;
}

/** What drive does per console (drive-consoles.ts): each console's folder supplies its own. */
const CONSOLES: readonly DriveConsole[] = [
    {
        id: 'n64',
        attract: attractN64,
        tas: tasN64,
        codes: runCodes,
        series: N64_SERIES,
        searchFlags: N64_SEARCH_FLAGS,
    },
    {
        id: 'psx',
        attract: ({ game, ...run }) => runPsxAttract({ disc: game, ...run }),
        tas: ({ game, ...run }) => runPsxTas({ disc: game, ...run }),
        codes: runPsxCodes,
        series: PSX_SERIES,
        searchFlags: PSX_SEARCH_FLAGS,
    },
];

/** `find <dir>` or `codes <dir> <cheats.txt>`, over a snapshot series of whichever console
 * made it. */
function searchSnapshots(command: 'find' | 'codes', args: readonly string[]): number {
    const { flags, rest } = splitFlags(args);
    const [dir, cheats] = rest;
    if (!dir || rest.length !== (command === 'find' ? 1 : 2)) return usage();
    return searchSeries(CONSOLES, { command, dir, cheats, flags });
}

/** Runs one `drive` subcommand, or prints the help it asks for; the exit code. */
export async function runDrive(args: readonly string[]): Promise<number> {
    const help = helpFor(args);
    if (help === undefined) return runCommand(args);
    process.stdout.write(`${help}\n`);
    return 0;
}

/** The subcommands that take the rest of the command line as they find it. */
const LINE_COMMANDS: ReadonlyMap<string, (args: readonly string[]) => Promise<number> | number> =
    new Map<string, (args: readonly string[]) => Promise<number> | number>([
        ['tas', tas],
        ['attract', attract],
        ['ra', ra],
        ['find', a => searchSnapshots('find', a)],
        ['codes', a => searchSnapshots('codes', a)],
        ['m64', m64],
        ['sha1', imageSha1],
        ['headless', headless],
        ['ram', a => ramCommand(a, frozen) ?? usage()],
    ]);

async function runCommand(args: readonly string[]): Promise<number> {
    const [command, first, ...rest] = args;
    const pid = Number(first);
    const lineCommand = command === undefined ? undefined : LINE_COMMANDS.get(command);
    if (lineCommand) return lineCommand(args.slice(1));
    switch (command) {
        case 'freeze':
        case 'thaw':
            process.kill(pid, command === 'freeze' ? 'SIGSTOP' : 'SIGCONT');
            return 0;
        case 'frame': {
            if (!rest[0]) break;
            const memory = n64Screen(await attachConsole(pid));
            const viCurr = findViCurr(memory);
            const screen = frozen(pid, () => readScreen(memory, viCurr));
            fs.writeFileSync(rest[0], encodePng(screen));
            process.stdout.write(`${screen.width}×${screen.height} -> ${rest[0]}\n`);
            return 0;
        }
        case 'peek': {
            const memory = await attachConsole(pid);
            const values = frozen(pid, () => rest.map(spec => [spec, peek(memory, spec)]));
            process.stdout.write(`${JSON.stringify(Object.fromEntries(values))}\n`);
            return 0;
        }
        case 'press':
            if (!first) break;
            await press([first, ...rest]);
            return 0;
        case undefined:
            break;
    }
    return usage();
}
