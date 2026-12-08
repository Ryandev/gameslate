import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    LinuxProcMemoryReader,
    findViCurr,
    n64MemoryOf,
    readCommandLine,
    readScreen,
    romFromCommandLine,
    type GameMemory,
} from '@gameslate/sources';
import { encodePng } from '../assets/png.js';
import { readBk2 } from './bk2.js';
import { attractMovie } from './attract.js';
import { pressHold } from './boot-steps.js';
import { type TasInput, planAlteredTas, refusePressesOff, tasInput } from './altered-run.js';
import { movieForBizhawk } from './bk2-settings.js';
import { convertM64 } from './m64-run.js';
import { runCodes } from './codes-run.js';
import { runFind } from './find-run.js';
import { bizhawkVersionFlag, bizhawkVersionFor, movieOrigin, parseWatch } from './bizhawk.js';
import { type BizhawkHost, runBizhawkTas, windowsBizhawkHost } from './bizhawk-run.js';
import { collectBizhawkRun } from './bizhawk-collect.js';
import { portOf, retroArchCommand } from './retroarch-command.js';
import { padInput, pressPad } from './retroarch-pad.js';
import { bizhawkSnapshotRoot, sha1 } from './tas-run.js';
import { retroArchPlan, tasInRetroArch } from './retroarch-tas.js';
import { X11Keyboard } from './x11-input.js';

/*
 * `gameslate drive …`: what an agent needs to verify a plugin against a running N64 emulator
 * without a person (docs/emulator-driving.md). Freeze and resume the emulator, read the screen
 * the game drew (from RDRAM), read guest values, and press keys in its window.
 */

const USAGE = [
    'usage: gameslate drive freeze <pid> | thaw <pid>',
    '       gameslate drive frame <pid> <out.png>       the screen, from RDRAM (frozen while read)',
    '       gameslate drive peek <pid> <0xaddr:size> …  guest values (big-endian, signed)',
    "       gameslate drive press [--pid <pid>] <key> [<holdMs>] …   keys (XTEST), into pid's window",
    "         a key pad:<BUTTON> (pad:START, pad:B) goes to RetroArch's network RetroPad instead",
    '       gameslate drive tas <movie.bk2> <rom> <frame>[,<frame>…] --retroarch <exe> --core <.so>',
    '         [--options <core-options.cfg>] [--port <n>]   cores: parallel_n64, mupen64plus_next',
    '         [--opposite-c allow]  parallel_n64 only: send opposite C buttons held together as neither (refused otherwise)',
    '       gameslate drive tas <movie.bk2> <rom> <frame>[,<frame>…] --emulator bizhawk',
    "         the movie's own emulator (Windows BizHawk from WSL, fetched into %LOCALAPPDATA%\\GameSlate)",
    '         [--watch 0x80xxxxxx:<1|2|4>,…]  also snapshot whenever one changes, and at the end ("-" for no frames)',
    "         [--bizhawk <version>]  another BizHawk than the movie's (when its own can't run here)",
    '         [--resume <frame>]  carry on from the state a stopped run kept at that frame',
    '         [--collect <run id>]  file the snapshots of a run this command stopped watching (the id it printed)',
    '         [--video gliden64|angrylion]  replay a copy on that video plugin (a Jabo movie needs one: 2.x has no Jabo)',
    '         [--cpu interpreter|dynarec]  replay a copy on that core (the 1.x dynarec sits at frame 0 on Windows 11 24H2)',
    '         replay a BizHawk N64 movie in RetroArch to each frame; snapshot (state, save, RDRAM,',
    '         screen) in ~/.cache/gameslate/snapshots/<rom sha1>/<movie>/<frame>/',
    '         [--poke <frame>:<u8|u16|u32|f32>@0x80xxxxxx=<value>[:hold],…] [--poke-file <file>]  write RAM at that',
    '         frame (once, or every frame until the next poke of it), snapshot just before and 30 and 120 frames on;',
    '         files apart from the unpoked snapshots, with pokes.json, and poked.json in each snapshot after a poke',
    '         [--press <frame>:<button>[:<frames held>],…] or [--steps "Start, wait 1s, A" | --steps-file <f>] --steps-at <frame>:',
    "         hold buttons on top of the movie's input from that frame (4 frames unless given), planned and followed blind;",
    '         snapshotted and filed as a poke is (pokes.json), played from a copy of the movie with them in its input',
    "         [--quiet <from>-<to>,…] the movie's own pad at rest over those input lines (a --steps-at recipe quiets its span)",
    '       gameslate drive attract <rom.z64> <frames> --every <n> | --watch 0x80xxxxxx:<1|2|4>,…',
    '         power on and send no input for that many frames, so the game plays its attract demos, in',
    '         BizHawk (2.9.1 unless --bizhawk); snapshot every n frames and on each watched change.',
    "         [--pak none|memory|rumble] player 1's pak; [--press <frame>:<button>,…] held 4 frames, past a",
    '         boot prompt; or a boot recipe followed blind: [--steps "wait 10s, Start, wait 1s, A"] or',
    '         [--steps-file <game>-load-save.steps]; [--save <.eep|.mpk|.sra|.fla|.SaveRAM>] start from that',
    '         save ([--save-order cart|swapped] for a .sra or .fla). Takes --resume, --collect, --video, --cpu and --poke as tas does',
    '         --retroarch <exe> --core <.so> [--options <cfg>] [--port <n>]: in RetroArch instead, as tas does, for a',
    "         game BizHawk can't boot; takes --every, --pak, --press and recipes, refuses BizHawk's flags and --save",
    '       gameslate drive m64 <movie.m64> <rom> --out <movie.bk2> [--bizhawk <version>] [--inexact allow]   a mupen64 movie as a .bk2 (one BizHawk pass)',
    '       gameslate drive ra [--port <n>] <COMMAND …>     a RetroArch network command, and its answer',
    '       gameslate drive find <snapshot dir> --values 10,19,30 | --changes changed,same',
    '         [--at <frame>,…] (default: every snapshot) [--limit <n>] [--decomp <dir|.elf>]',
    '         [--poked allow] (snapshots after a --poke are refused otherwise)',
    '         [--objdump <mips objdump>]  RAM addresses (1/2/4 bytes, big-endian) whose values are',
    '         these at those snapshots ("?" for any), or that change in exactly those steps; ranked,',
    '         with the decomp functions that load or store each',
    '       gameslate drive codes <snapshot dir> <cheats.txt|.cht|scripthawk.lua> [--at <frame>,…] [--rom <rom>] [--version <release>] [--flag-base <addr>]',
    '         each RAM value a GameShark / Action Replay list names (80/81, A0/A1, 88/89, D0-D3,',
    '         50 repeaters), read at those snapshots, with how often the series changes it; a',
    "         Project64 .cht needs --rom, and refuses one its header CRC doesn't name; [--poked allow] as find",
].join('\n');

/* RAM is searched for in the background: a few seconds the first time */
const ATTACH_TRIES = 120;
const ATTACH_RETRY_MS = 500;

async function attach(pid: number): Promise<GameMemory> {
    const reader = LinuxProcMemoryReader.open(pid);
    if (!reader) throw new Error(`can't read process ${pid}`);
    const commandLine = readCommandLine(pid);
    const rom = romFromCommandLine(commandLine);
    if (!rom) throw new Error(`process ${pid} has no N64 ROM on its command line`);
    const mem = {
        regions: () => reader.readableRegions(),
        read: (a: bigint, n: number) => reader.read(a, n),
    };
    for (let i = 0; i < ATTACH_TRIES; i++) {
        const memory = n64MemoryOf(mem, rom, commandLine, { memPath: `/proc/${pid}/mem` });
        if (memory) return memory;
        await new Promise(resolve => setTimeout(resolve, ATTACH_RETRY_MS));
    }
    throw new Error(`no N64 RAM found in process ${pid} (has the game booted?)`);
}

/* runs `read` with the emulator stopped, so the frame and values are one moment */
function frozen<T>(pid: number, read: () => T): T {
    process.kill(pid, 'SIGSTOP');
    try {
        return read();
    } finally {
        process.kill(pid, 'SIGCONT');
    }
}

/** One value: `0x8011acb4:2` (size 1, 2 or 4; read signed, big-endian). */
export function parsePeek(spec: string): { address: bigint; size: 1 | 2 | 4 } {
    const m = /^0x([0-9a-fA-F]{1,8}):([124])$/.exec(spec);
    if (!m?.[1] || !m[2]) throw new Error(`"${spec}" isn't 0x<address>:<1|2|4>`);
    const size = Number(m[2]);
    return { address: BigInt(`0x${m[1]}`), size: size === 1 ? 1 : size === 2 ? 2 : 4 };
}

function peek(memory: GameMemory, spec: string): number {
    const { address, size } = parsePeek(spec);
    const buf = memory.read(address, size);
    if (!buf) throw new Error(`can't read ${spec}`);
    return size === 1 ? buf.readInt8(0) : size === 2 ? buf.readInt16BE(0) : buf.readInt32BE(0);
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

/** `attract <rom> <frames>`: an idle movie for the ROM, replayed in BizHawk or RetroArch with its snapshots. */
async function attract(args: readonly string[]): Promise<number> {
    const { flags, rest } = splitFlags(args);
    const [rom, length] = rest;
    if (rest.length !== 2 || !rom || !length) return usage();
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
    const log = (line: string) => process.stderr.write(`${line}\n`);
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

async function tas(args: readonly string[]): Promise<number> {
    const { flags, rest } = splitFlags(args);
    const [moviePath, rom, frameList] = rest;
    if (!moviePath || !rom || !frameList) return usage();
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
    const log = (line: string) => process.stderr.write(`${line}\n`);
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

/** `find <dir>` or `codes <dir> <cheats.txt>`, over a snapshot series. */
function searchSnapshots(command: 'find' | 'codes', args: readonly string[]): number {
    const { flags, rest } = splitFlags(args);
    const [dir, cheats] = rest;
    if (command === 'find') return rest.length === 1 && dir ? runFind(dir, flags) : usage();
    return rest.length === 2 && dir && cheats ? runCodes(dir, cheats, flags) : usage();
}

/** Runs one `drive` subcommand; the exit code. */
export async function runDrive(args: readonly string[]): Promise<number> {
    const [command, first, ...rest] = args;
    const pid = Number(first);
    switch (command) {
        case 'freeze':
        case 'thaw':
            process.kill(pid, command === 'freeze' ? 'SIGSTOP' : 'SIGCONT');
            return 0;
        case 'frame': {
            if (!rest[0]) break;
            const memory = await attach(pid);
            const viCurr = findViCurr(memory);
            const screen = frozen(pid, () => readScreen(memory, viCurr));
            fs.writeFileSync(rest[0], encodePng(screen));
            process.stdout.write(`${screen.width}×${screen.height} -> ${rest[0]}\n`);
            return 0;
        }
        case 'peek': {
            const memory = await attach(pid);
            const values = frozen(pid, () => rest.map(spec => [spec, peek(memory, spec)]));
            process.stdout.write(`${JSON.stringify(Object.fromEntries(values))}\n`);
            return 0;
        }
        case 'press':
            if (!first) break;
            await press([first, ...rest]);
            return 0;
        case 'tas':
            return tas(args.slice(1));
        case 'attract':
            return attract(args.slice(1));
        case 'ra':
            return ra(args.slice(1));
        case 'find':
        case 'codes':
            return searchSnapshots(command, args.slice(1));
        case 'm64':
            return m64(args.slice(1));
    }
    return usage();
}
