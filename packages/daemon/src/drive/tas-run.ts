import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findViCurrIfSet, readScreen } from '@gameslate/sources';
import { encodePng } from '../assets/png.js';
import type { MovieFrame } from './bk2.js';
import { retroArchCommand } from './retroarch-command.js';
import { FRAMES_NAMED, logInexact, recordInexact } from './inexact-snapshot.js';
import { type N64Core, n64CoreOf } from './n64-cores.js';
import { encodeReplay, padEvents } from './retroarch-replay.js';
import { coreStateOf, rdramFromState, rdramMemory } from './retroarch-state.js';

/*
 * Replays a TAS movie in RetroArch (mupen64plus-next), unattended, to chosen frames, leaving a
 * snapshot at each: the save state, the save file (EEPROM), RDRAM and the screen. A later run
 * starts from the nearest snapshot instead of power-on. docs/emulator-driving.md has the why.
 *
 * Every stretch of play is a fresh RetroArch launched with `-P <replay>`, which pauses when the
 * replay runs out. RetroArch 1.22.2 runs one frame with no input before a replay takes over
 * (measured: a replay of k frames from a state advances k + 1, and the first gets no buttons).
 * From power-on that frame is harmless (the game reads no pad for its first ~400 frames), so
 * our emulated frame e plays movie frame e - 1 throughout, and the snapshot "frame X" is the
 * game after movie frames 0..X-1. Resuming from snapshot X, the input-less frame stands in for
 * movie frame X, so only snapshots at frames the movie leaves neutral can be resumed from.
 *
 * Resets in a movie aren't replayed yet: the run stops before the first one. RetroArch's RESET
 * works (with quit_press_twice off), but a state taken in the frames after it hung the core when
 * resumed (the console's NMI was still pending), and after a FRAMEADVANCE RetroArch 1.22.2
 * ignored SAVE_STATE, so there was no exact way to step past the reset and keep a snapshot.
 */

/** Play movie frames [from, to): from power-on, or resumed from the snapshot at `from`. */
export interface TasPlay {
    from: number;
    to: number;
    resume: boolean;
}

export function isNeutral(frame: MovieFrame | undefined): boolean {
    return (
        frame !== undefined &&
        !frame.reset &&
        frame.pad.x === 0 &&
        frame.pad.y === 0 &&
        frame.pad.buttons.size === 0
    );
}

/** Movie frames a play hands RetroArch's replay: the first is stood in for when resuming. */
export function replayFrames(frames: readonly MovieFrame[], play: TasPlay): MovieFrame[] {
    return frames.slice(play.resume ? play.from + 1 : play.from, play.to);
}

/** How to get from the snapshot at `from` (0: power-on) to frame `to`. */
export function planTasRun(frames: readonly MovieFrame[], from: number, to: number): TasPlay {
    if (to > frames.length) throw new Error(`the movie has ${frames.length} frames, not ${to}`);
    if (to <= from) throw new Error(`frame ${to} isn't after ${from}`);
    const reset = frames.slice(from, to).findIndex(f => f.reset);
    if (reset >= 0) {
        throw new Error(
            `the movie resets at frame ${from + reset}, and replaying past a reset isn't supported yet (tas-run.ts says why)`,
        );
    }
    const resume = from > 0;
    if (resume && !isNeutral(frames[from])) {
        throw new Error(
            `can't resume at frame ${from}: the movie holds input there, and RetroArch plays its first frame without any`,
        );
    }
    if (resume && to === from + 1)
        throw new Error(`frame ${to} is one past the snapshot at ${from}; pick another`);
    return { from, to, resume };
}

export interface TasRunOptions {
    retroarch: string;
    /** the libretro core library */
    core: string;
    /** its options: n64-cores.ts's for the core, with the caller's on top (`coreOptionsFor`) */
    coreOptions: Readonly<Record<string, string>>;
    rom: string;
    frames: readonly MovieFrame[];
    /** snapshots for this movie on this ROM */
    snapshotDir: string;
    port: number;
    log: (line: string) => void;
    /** `--opposite-c allow`: send opposite C buttons the core can't hold together as neither, rather than refuse */
    allowOppositeC: boolean;
}

const WORK_DIR = path.join(os.homedir(), '.cache', 'gameslate', 'retroarch');
const POLL_MS = 200;
const REPLAY_STARTUP_MS = 60_000;
const SLOWEST_FPS = 15;
const FILE_TIMEOUT_MS = 20_000;
const SAVE_STATE_ATTEMPTS = 4;
const SAVE_STATE_WAIT_MS = 4000;
/* SAVE_STATE is a hotkey: it needs a poll without it between presses */
const HOTKEY_GAP_MS = 80;
const EXIT_TIMEOUT_MS = 5000;
const FRAME_DIGITS = 6;
/* power-on replays before 2026-12-07 lost their first 16 bytes to RetroArch 1.22
   (retroarch-replay.ts), so their snapshots are some frames early: never resume from them */
const SNAPSHOT_GENERATION = 2;

/**
 * Where the snapshots of `movie` on `rom` live: never in a repo (they hold game data). One set
 * per core and options, since a change makes old ones stale.
 */
export function snapshotRoot(
    romSha1: string,
    movieSha1: string,
    core: string,
    coreOptions: Readonly<Record<string, string>>,
): string {
    const setup = JSON.stringify([
        path.basename(core),
        Object.entries(coreOptions).sort(),
        SNAPSHOT_GENERATION,
    ]);
    const name = `${movieSha1.slice(0, 12)}-${sha1(Buffer.from(setup)).slice(0, 8)}`;
    return path.join(os.homedir(), '.cache', 'gameslate', 'snapshots', romSha1, name);
}

/** Snapshots of a movie replayed in BizHawk `version`, beside RetroArch's. */
export function bizhawkSnapshotRoot(romSha1: string, movieSha1: string, version: string): string {
    const name = `${movieSha1.slice(0, 12)}-bizhawk-${version}`;
    return path.join(os.homedir(), '.cache', 'gameslate', 'snapshots', romSha1, name);
}

export function sha1(data: Buffer): string {
    return crypto.createHash('sha1').update(data).digest('hex');
}

const frameDir = (root: string, frame: number) =>
    path.join(root, String(frame).padStart(FRAME_DIGITS, '0'));

/** The latest snapshot a run to `frame` can start from (itself, or one at a neutral frame), or 0. */
export function nearestSnapshot(
    root: string,
    frames: readonly MovieFrame[],
    frame: number,
): number {
    if (!fs.existsSync(root)) return 0;
    const usable = fs
        .readdirSync(root)
        .filter(name => /^\d+$/.test(name) && fs.existsSync(path.join(root, name, 'core.state')))
        .map(Number)
        .filter(f => f === frame || (f < frame - 1 && isNeutral(frames[f])));
    return Math.max(0, ...usable);
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor<T>(what: string, timeoutMs: number, probe: () => T | null): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const value = probe();
        if (value !== null) return value;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
        await sleep(POLL_MS);
    }
}

/** A file once it exists and its size holds still for one poll (RetroArch writes in a task). */
async function settledFile(
    file: string,
    what: string,
    timeoutMs = FILE_TIMEOUT_MS,
): Promise<Buffer> {
    let lastSize = -1;
    return waitFor(what, timeoutMs, () => {
        const size = fs.existsSync(file) ? fs.statSync(file).size : -1;
        const settled = size > 0 && size === lastSize;
        lastSize = size;
        return settled ? fs.readFileSync(file) : null;
    });
}

/** The core's options with `overrides` on top; the stick conversion's own can't be overridden. */
export function coreOptionsFor(
    core: N64Core,
    overrides: Readonly<Record<string, string>>,
): Record<string, string> {
    for (const [key, value] of Object.entries(overrides)) {
        const own = core.options[key];
        if (/astick|alt-map/.test(key) && own !== undefined && own !== value) {
            throw new Error(
                `${key} = "${value}" would break the stick conversion, which needs "${own}"`,
            );
        }
    }
    return { ...core.options, ...overrides };
}

function writeConfig(port: number, options: Readonly<Record<string, string>>): string {
    const dirs = ['saves', 'states', 'shots', 'system'];
    for (const dir of dirs) fs.mkdirSync(path.join(WORK_DIR, dir), { recursive: true });
    const config: Record<string, string> = {
        network_cmd_enable: 'true',
        network_cmd_port: String(port),
        network_remote_enable: 'false',
        savefile_directory: path.join(WORK_DIR, 'saves'),
        savestate_directory: path.join(WORK_DIR, 'states'),
        screenshot_directory: path.join(WORK_DIR, 'shots'),
        system_directory: path.join(WORK_DIR, 'system'),
        sort_savefiles_enable: 'false',
        sort_savestates_enable: 'false',
        sort_savefiles_by_content_enable: 'false',
        sort_savestates_by_content_enable: 'false',
        savestate_file_compression: 'false',
        savestate_auto_load: 'false',
        savestate_auto_save: 'false',
        savestate_thumbnail_enable: 'false',
        rewind_enable: 'false',
        run_ahead_enabled: 'false',
        replay_checkpoint_interval: '0',
        audio_driver: 'null',
        pause_nonactive: 'false',
        video_fullscreen: 'false',
        config_save_on_exit: 'false',
        fastforward_ratio: '0.000000',
        core_options_path: path.join(WORK_DIR, 'core-options.cfg'),
        global_core_options: 'true',
        game_specific_options: 'false',
    };
    const cfg = (entries: Record<string, string>) =>
        Object.entries(entries)
            .map(([k, v]) => `${k} = "${v}"\n`)
            .join('');
    fs.writeFileSync(path.join(WORK_DIR, 'core-options.cfg'), cfg(options));
    const configPath = path.join(WORK_DIR, 'retroarch.cfg');
    fs.writeFileSync(configPath, cfg(config));
    return configPath;
}

/* RetroArch names a game's state and save file after the ROM's file name */
const romBase = (rom: string) => path.basename(rom).replace(/\.[^.]+$/, '');
const statePathFor = (rom: string) => path.join(WORK_DIR, 'states', `${romBase(rom)}.state`);
const savePathFor = (rom: string) => path.join(WORK_DIR, 'saves', `${romBase(rom)}.srm`);

/** What RetroArch's log says of the replay it plays: null while it's still playing. */
export function replayLogVerdict(log: string): 'ended' | 'bad-token' | 'failed' | null {
    if (log.includes('Invalid replay token')) return 'bad-token';
    if (log.includes('[Replay] Failed') || log.includes('[ERROR] [Replay]')) return 'failed';
    return log.includes('movie playback ended') ? 'ended' : null;
}

export function replayFailure(
    verdict: 'bad-token' | 'failed',
    run: { fromPowerOn: boolean; logFile: string },
): string {
    if (verdict === 'failed') return `RetroArch couldn't play the replay (see ${run.logFile})`;
    const misread = `RetroArch misread the replay's frames (see ${run.logFile})`;
    return run.fromPowerOn
        ? `${misread}: a RetroArch other than 1.22 may read a version 1 replay's frames from byte 24, not 40 (retroarch-replay.ts, docs/emulator-driving.md)`
        : misread;
}

/** One RetroArch, from launch (playing a replay) to exit. */
class RetroArchRun {
    private constructor(
        private readonly child: ChildProcess,
        private readonly logFile: string,
        private readonly opts: TasRunOptions,
        /** a version 1 replay (from power-on), not a version 2 one resumed from a snapshot */
        private readonly fromPowerOn: boolean,
    ) {}

    static launch(
        opts: TasRunOptions,
        replay: Buffer,
        save: Buffer | null,
        fromPowerOn: boolean,
    ): RetroArchRun {
        const config = writeConfig(opts.port, opts.coreOptions);
        const replayPath = path.join(WORK_DIR, 'run.replay');
        fs.writeFileSync(replayPath, replay);
        const logFile = path.join(WORK_DIR, 'retroarch.log');
        /* the save file goes with the state: EEPROM is outside the core state, and games read it again */
        fs.rmSync(savePathFor(opts.rom), { force: true });
        fs.rmSync(statePathFor(opts.rom), { force: true });
        if (save) fs.writeFileSync(savePathFor(opts.rom), save);
        const out = fs.openSync(logFile, 'w');
        /* its own process group, so closing it reaches the AppImage's child too */
        const child = spawn(
            opts.retroarch,
            ['--config', config, '-L', opts.core, '-P', replayPath, '--verbose', opts.rom],
            { detached: true, stdio: ['ignore', out, out] },
        );
        fs.closeSync(out);
        return new RetroArchRun(child, logFile, opts, fromPowerOn);
    }

    private readLog(): string {
        return fs.existsSync(this.logFile) ? fs.readFileSync(this.logFile, 'utf8') : '';
    }

    async replayEnded(frames: number): Promise<void> {
        /* a hung core stops producing frames but stays up: allow a slow rate, not forever */
        const timeoutMs = REPLAY_STARTUP_MS + (frames / SLOWEST_FPS) * 1000;
        await waitFor('the replay to end', timeoutMs, () => {
            /* the log first: a RetroArch that quits on a bad replay still says why */
            const verdict = replayLogVerdict(this.readLog());
            if (verdict === 'bad-token' || verdict === 'failed') {
                throw new Error(
                    replayFailure(verdict, {
                        fromPowerOn: this.fromPowerOn,
                        logFile: this.logFile,
                    }),
                );
            }
            if (this.child.exitCode !== null || this.child.signalCode !== null) {
                throw new Error(`RetroArch exited during the replay (see ${this.logFile})`);
            }
            return verdict === 'ended' ? true : null;
        });
    }

    command(text: string): Promise<string | null> {
        return retroArchCommand(text, { port: this.opts.port });
    }

    /** RetroArch's state file now, and the EEPROM/SRAM it has written (none for some games). */
    async capture(): Promise<{ state: Buffer; save: Buffer | null }> {
        const statePath = statePathFor(this.opts.rom);
        const savePath = savePathFor(this.opts.rom);
        await this.command('SAVE_FILES');
        let state: Buffer | null = null;
        /* SAVE_STATE is a hotkey: one landing in the same poll as another press is dropped */
        for (let attempt = 0; attempt < SAVE_STATE_ATTEMPTS && !state; attempt++) {
            fs.rmSync(statePath, { force: true });
            await sleep(HOTKEY_GAP_MS);
            await this.command('SAVE_STATE');
            state = await settledFile(statePath, 'the save state', SAVE_STATE_WAIT_MS).catch(
                () => null,
            );
        }
        if (!state)
            throw new Error(
                `RetroArch wrote no save state after ${SAVE_STATE_ATTEMPTS} SAVE_STATEs`,
            );
        const save = fs.existsSync(savePath) ? fs.readFileSync(savePath) : null;
        return { state, save };
    }

    async close(): Promise<void> {
        const pid = this.child.pid;
        if (pid === undefined) return;
        if (this.child.exitCode === null && this.child.signalCode === null)
            process.kill(-pid, 'SIGTERM');
        await waitFor('RetroArch to exit', EXIT_TIMEOUT_MS, () =>
            this.child.exitCode !== null || this.child.signalCode !== null ? true : null,
        ).catch(() => process.kill(-pid, 'SIGKILL'));
    }
}

/** Writes the snapshot for `frame`: state, save, RDRAM and screen. */
export function writeSnapshot(
    root: string,
    frame: number,
    state: Buffer,
    save: Buffer | null,
): string {
    const dir = frameDir(root, frame);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'core.state'), state);
    if (save) fs.writeFileSync(path.join(dir, 'save.srm'), save);
    const rdram = rdramFromState(state);
    fs.writeFileSync(path.join(dir, 'rdram.bin'), rdram);
    const memory = rdramMemory(rdram);
    /* boot's first frames have no video context yet, so no screen to draw: the state still files */
    const viCurr = findViCurrIfSet(memory);
    if (viCurr !== undefined) {
        fs.writeFileSync(path.join(dir, 'screen.png'), encodePng(readScreen(memory, viCurr)));
    }
    return dir;
}

function readSnapshot(root: string, frame: number): { state: Buffer; save: Buffer | null } {
    const dir = frameDir(root, frame);
    const savePath = path.join(dir, 'save.srm');
    return {
        state: fs.readFileSync(path.join(dir, 'core.state')),
        save: fs.existsSync(savePath) ? fs.readFileSync(savePath) : null,
    };
}

/** Frames of play after which a run to a frame that can't be resumed from stops to leave one that can */
const WAYPOINT_FRAMES = 600;

/** The last frame before `to` that a later run could resume from, if it's worth stopping at. */
export function waypointBefore(
    frames: readonly MovieFrame[],
    from: number,
    to: number,
): number | null {
    if (isNeutral(frames[to])) return null;
    for (let f = to - 2; f > from + WAYPOINT_FRAMES; f--) if (isNeutral(frames[f])) return f;
    return null;
}

/** Plays the movie to `to`, from the nearest snapshot, and returns the snapshot's directory. */
export async function runTasTo(opts: TasRunOptions, to: number): Promise<string> {
    const from = nearestSnapshot(opts.snapshotDir, opts.frames, to);
    if (from === to) {
        /* the play that made it warned once, if it was inexact: say it again */
        logInexact(frameDir(opts.snapshotDir, to), to, opts.log);
        return frameDir(opts.snapshotDir, to);
    }
    if (!n64CoreOf(opts.core).resumable) return playTo(opts, 0, to);
    const waypoint = waypointBefore(opts.frames, from, to);
    if (waypoint !== null) await runTasTo(opts, waypoint);
    return playTo(opts, nearestSnapshot(opts.snapshotDir, opts.frames, to), to);
}

/**
 * A play's frames as RetroArch's replay for `core`: the bytes, their frames, the movie frames
 * that had the stick clamped, and those holding opposite C buttons the core couldn't send.
 */
export function replayOf(
    frames: readonly MovieFrame[],
    play: TasPlay,
    core: N64Core,
    startState: Buffer | null,
): { replay: Buffer; length: number; clamped: number[]; oppositeC: number[] } {
    const clamped: number[] = [];
    const oppositeC: number[] = [];
    const first = play.resume ? play.from + 1 : play.from;
    const events = replayFrames(frames, play).map((f, i) => {
        const e = padEvents(f.pad, core);
        if (e.clamped) clamped.push(first + i);
        if (e.oppositeC) oppositeC.push(first + i);
        return e.events;
    });
    return { replay: encodeReplay(events, startState), length: events.length, clamped, oppositeC };
}

/**
 * Frames holding opposite C buttons `core` can't send: refused, since sending neither is input
 * the movie never recorded, unless `allow`ed; then the note to log. Null when there are none.
 */
export function checkOppositeC(
    frames: readonly number[],
    core: N64Core,
    allow: boolean,
): string | null {
    if (frames.length === 0) return null;
    const named = `${frames.length} frames (first at ${frames.slice(0, FRAMES_NAMED).join(', ')})`;
    if (!allow) {
        throw new Error(
            `${named} hold opposite C buttons, which ${core.name} sends through the right stick, one way per axis. ` +
                'mupen64plus_next replays them exactly; --opposite-c allow sends them as neither',
        );
    }
    return `${named} held opposite C buttons, sent as neither`;
}

/* `--opposite-c allow` lets a core that can't hold opposite C buttons send them as neither */
export function allowsOppositeC(flags: ReadonlyMap<string, string>): boolean {
    const value = flags.get('opposite-c');
    if (value !== undefined && value !== 'allow')
        throw new Error(`--opposite-c takes "allow", not "${value}"`);
    return value === 'allow';
}

async function playTo(opts: TasRunOptions, from: number, to: number): Promise<string> {
    const play = planTasRun(opts.frames, from, to);
    const core = n64CoreOf(opts.core);
    const start = play.resume ? readSnapshot(opts.snapshotDir, from) : null;
    const prior = play.resume ? logInexact(frameDir(opts.snapshotDir, from), from, opts.log) : null;
    const { replay, length, clamped, oppositeC } = replayOf(
        opts.frames,
        play,
        core,
        start ? coreStateOf(start.state) : null,
    );
    opts.log(`play ${play.from}..${play.to - 1}${play.resume ? '' : ' from power-on'}`);
    /* said before the run, so a run that dies or desyncs after such a frame still shows it */
    const note = checkOppositeC(oppositeC, core, opts.allowOppositeC);
    if (note) opts.log(note);
    const run = RetroArchRun.launch(opts, replay, start?.save ?? null, start === null);
    try {
        await run.replayEnded(length);
        const end = await run.capture();
        if (clamped.length > 0)
            opts.log(
                `${clamped.length} frames held the stick past what the core can send, and were clamped`,
            );
        const dir = writeSnapshot(opts.snapshotDir, to, end.state, end.save);
        recordInexact(dir, prior, clamped, oppositeC);
        return dir;
    } finally {
        await run.close();
    }
}
