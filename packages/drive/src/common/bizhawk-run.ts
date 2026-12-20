import fs from 'node:fs';
import path from 'node:path';
import {
    type Resume,
    HEARTBEAT_PREFIX,
    bizhawkVersionFor,
    movieOrigin,
    snapshotName,
} from './bizhawk.js';
import { ensureBizhawk } from './bizhawk-install.js';
import {
    LostSightError,
    type RunFiles,
    type RunReader,
    sizeOf,
    textOf,
    writeRunRecord,
} from './run-files.js';
import {
    type RemoteRunFolder,
    fetchRemoteRun,
    machineOf,
    pullOrLost,
    stopHintFor,
} from './remote-run.js';
import { wallClockMs } from '@gameslate/sources';
import { guard } from '@gameslate/sdk';

/*
 * `drive tas --emulator bizhawk` for any console: one BizHawk run plays the movie and leaves its
 * outputs in a folder on Windows; they're then filed as snapshots. BizHawk lives in
 * %LOCALAPPDATA%\GameSlate\emulators\BizHawk-<v>. What differs between consoles (the script's
 * RAM, how a frame is filed, how the game is copied, the core's settings) comes in a
 * `BizhawkConsole` from the console's folder.
 */

/** What the run needs from the host; tests swap in fakes. */
export interface BizhawkHost {
    /** a folder Windows can write and WSL can read (under %LOCALAPPDATA%\GameSlate) */
    gameslateDir: () => string;
    windowsPath: (linuxPath: string) => string;
    /** TASEmulators/BizHawk's release for a tag, as GitHub's API returns it */
    release: (tag: string) => unknown;
    /** downloads a zip, refuses it unless its sha256 is `sha256`, and unpacks it into `dir` */
    install: (url: string, dir: string, sha256: string) => void;
    /** starts BizHawk on the run in `outDir`; its PID */
    start: (exe: string, args: readonly string[], workingDir: string, outDir?: string) => number;
    alive: (pid: number) => boolean;
    kill: (pid: number) => void;
    /** the PIDs of every EmuHawk running on Windows */
    running: () => number[];
    sleep: (ms: number) => Promise<void>;
    /** milliseconds on the monotonic clock (`monotonicMs`), for the run's deadlines */
    now: () => number;
    /** reads the run's folder while BizHawk writes it */
    files: RunFiles;
    /** set when BizHawk runs on another machine (the gaming PC, common/pc-host.ts) */
    remote?: RemoteRunFolder;
}

/** One frame filed: its folder, and whether its RAM was the empty RAM of a console reset. */
export interface FiledSnapshot {
    dir: string;
    reset: boolean;
}

/** What a console's run brings to BizHawk's: its script, its game's copy, how it files a frame. */
export interface BizhawkConsole {
    /** the Lua script, writing into `outDir` (as Windows opens it) */
    script: (outDir: string, frames: readonly number[], resume: Resume | undefined) => string;
    /** copies the game into the run folder: the file BizHawk opens, and every copy to delete after */
    copyGame: (game: string, outDir: string) => { open: string; copies: string[] };
    /** config.ini entries beside the unattended ones (common/bizhawk-install.ts), for this BizHawk's folder */
    config?: (bizhawkDir: string) => Record<string, unknown>;
    /** files one frame's outputs as a snapshot */
    fileSnapshot: (
        r: RunReader,
        outDir: string,
        frame: number,
        snapshotDir: string,
    ) => Promise<FiledSnapshot>;
    /**
     * Files the script writes besides frames that mustn't outlast the run (the PS1's BIOS dump):
     * what they show is recorded in the run folder, then they are deleted. `over` says BizHawk
     * has stopped, so a file it may still be writing can go too. Called before any frame is
     * filed and wherever the run's inputs are deleted.
     */
    settleRunFiles?: (r: RunReader, outDir: string, over: boolean) => Promise<void>;
    /** before any frame is filed: refuses a run whose frames mustn't be filed (the wrong BIOS booted) */
    beforeFiling?: (r: RunReader, outDir: string) => Promise<void>;
    /** once every frame the script took is filed (marks poked ones; checks what a frame alone can't) */
    afterFiling: (
        r: RunReader,
        outDir: string,
        snapshotDir: string,
        snapshots: ReadonlyMap<number, FiledSnapshot>,
    ) => Promise<void>;
    /** added when a run stalls before its first heartbeat past frame 0 */
    startHint?: string;
}

/* powershell() has already retried the interop call: still failing, BizHawk's state is unknown */
function aliveOrLost(host: BizhawkHost, pid: number): boolean {
    try {
        return host.alive(pid);
    } catch (e) {
        throw new LostSightError(
            `couldn't ask Windows whether BizHawk is running: ${errorText(e)}`,
            { cause: e },
        );
    }
}

export interface BizhawkRunOptions {
    host: BizhawkHost;
    header: ReadonlyMap<string, string>;
    moviePath: string;
    /** the game BizHawk loads: a ROM, a disc's .cue */
    game: string;
    frames: readonly number[];
    /** a BizHawk to use instead of the one the movie's version calls for */
    bizhawkVersion?: string;
    snapshotDir: string;
    /** a frame an earlier, stopped run kept a snapshot of: play on from its state */
    resumeFrom?: number;
    /** where that snapshot is, if not in snapshotDir (a poked run resumes from the game's own) */
    resumeDir?: string;
    log: (line: string) => void;
    /** how long the whole run may take */
    timeoutMs: number;
    console: BizhawkConsole;
}

const POLL_MS = 2000;
/*
 * The script's first line lands within seconds of the game loading; none after this long means
 * BizHawk is stuck, usually behind a modal box nobody will click (a config version warning, a
 * load error), so it's stopped rather than left on the user's desktop.
 */
const STARTUP_MS = 3 * 60 * 1000;
/*
 * The script logs a heartbeat each time the frame count passes a multiple of HEARTBEAT_FRAMES (once
 * per count, so a stuck emulator stops the log), so a log that stops growing this long means
 * the script or the emulation stopped: a Lua error the script didn't catch leaves BizHawk
 * playing on with nothing logged, and on Windows 11 24H2 old Mupen64Plus code (the dynarec)
 * sits at frame 0. Without this, the run waited out its whole two-hour timeout.
 */
const STALL_MS = 10 * 60 * 1000;
/* how long a stopped BizHawk gets to exit and release its files */
const EXIT_WAIT_MS = 30 * 1000;

/** The frames the script snapshotted, from its log's `snapshot <frame>` lines. */
export function snapshotFrames(log: string): number[] {
    return [...log.matchAll(/^snapshot (\d+)$/gm)].map(m => Number(m[1]));
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/*
 * A run never starts beside another EmuHawk: on 2026-12-05 two hung ones from earlier runs kept
 * WSL's interop timing out ("UtilAcceptVsock: accept4 failed 110") until they were found and
 * stopped. It may be the player's own, so it is named, never stopped.
 */
export function refuseBesideEmuHawk(host: BizhawkHost): void {
    const pids = host.running();
    if (pids.length === 0) return;
    throw new Error(
        `EmuHawk is already running (${machineOf(host)} PID ${pids.join(', ')}): close it first, or if it is a hung run of ours, ${host.remote ? 'stop it there' : `Stop-Process -Id ${pids.join(',')}`}`,
    );
}

/**
 * Stops BizHawk and deletes the run's inputs (and, for a remote BizHawk, copies its last files
 * back and deletes its run folder there). For a run that failed, a BizHawk it couldn't stop
 * comes back as a note for the run's own error, never as an error of its own: thrown, it
 * replaced why the run stopped and skipped filing the snapshots taken (review, 2026-12-05).
 */
export async function cleanupRun(
    host: BizhawkHost,
    run: { pid: number; outDir: string },
    inputs: readonly string[],
    finished: boolean,
): Promise<string> {
    const { pid, outDir } = run;
    let note = '';
    try {
        if (host.alive(pid)) host.kill(pid);
    } catch (e) {
        /* Recovered: snapshots.lua calls client.exit() right after done.txt; don't lose the run if
         * Stop-Process raced BizHawk's own exit */
        if (!finished)
            note = `; couldn't stop BizHawk (${machineOf(host)} PID ${pid}; it may still be running: ${stopHintFor(host, pid)}): ${errorText(e)}`;
    }
    try {
        /* Windows keeps a stopped process's files locked until it has exited: deleting the ROM
         * copy before then threw EACCES, which hid why the run stopped (2026-12-03) */
        for (let waited = 0; host.alive(pid) && waited < EXIT_WAIT_MS; waited += POLL_MS)
            await host.sleep(POLL_MS);
    } catch {
        /* Recovered: interop is down (the same failure that stopped Stop-Process): stop waiting, still delete */
    }
    for (const f of inputs) fs.rmSync(f, { force: true });
    if (host.remote) note += fetchRemoteRun(host.remote, outDir, finished);
    return note;
}

/** Files each frame the script snapshotted; the folders, by frame. */
async function fileSnapshots(
    host: BizhawkHost,
    console: BizhawkConsole,
    run: { outDir: string; snapshotDir: string },
    frames: readonly number[],
): Promise<Map<number, string>> {
    const { outDir, snapshotDir } = run;
    await console.settleRunFiles?.(host, outDir, false);
    await console.beforeFiling?.(host, outDir);
    const filed = new Map<number, FiledSnapshot>();
    for (const frame of frames)
        filed.set(frame, await console.fileSnapshot(host, outDir, frame, snapshotDir));
    await console.afterFiling(host, outDir, snapshotDir, filed);
    return new Map([...filed].map(([frame, f]) => [frame, f.dir]));
}

/*
 * A run stopped early (BizHawk closed, a stall, the deadline) keeps the snapshots its script had
 * already logged, and says how to carry on from the last one (`--resume`) instead of the movie's
 * start. On 2026-12-04 a Bomberman Hero replay closed at frame 242500 of 307110 lost 97
 * snapshots; the same day a Space Station Silicon Valley rerun, believed to resume, replayed
 * 62500 frames again.
 */
export async function keepTaken(
    host: BizhawkHost,
    console: BizhawkConsole,
    run: { outDir: string; snapshotDir: string; logName: string },
): Promise<string> {
    const logFile = path.join(run.outDir, 'log.txt');
    if ((await sizeOf(host, logFile)) === undefined) return '';
    const log = await textOf(host, logFile);
    const frames = snapshotFrames(log);
    if (frames.length === 0) return '';
    await fileSnapshots(host, console, run, frames);
    /* the log of every watched change is the evidence for the snapshots kept beside it */
    fs.writeFileSync(path.join(run.snapshotDir, run.logName), log);
    return ` (kept the ${frames.length} snapshots taken, to frame ${frames.at(-1)}; --resume ${frames.at(-1)} carries on from there)`;
}

/*
 * The kept state to resume from. Checked before BizHawk is fetched; a frame at or before it
 * can't be reached from there, so asking for one is refused rather than silently skipped.
 */
function keptResumeState(opts: BizhawkRunOptions): { kept: string; frame: number } | undefined {
    const frame = opts.resumeFrom;
    if (frame === undefined) return undefined;
    const kept = path.join(
        opts.resumeDir ?? opts.snapshotDir,
        snapshotName(frame),
        'bizhawk.state',
    );
    guard(fs.existsSync(kept), `no kept snapshot of frame ${frame} to resume from (${kept})`);
    const before = opts.frames.filter(f => f <= frame);
    guard(
        before.length <= 0,
        `--resume ${frame} can't reach frame ${before.join(', ')}: ask for later frames`,
    );
    return { kept, frame };
}

/** The kept state, copied into the run's folder (a Windows path BizHawk opens). */
function copyKept(
    k: { kept: string; frame: number },
    outDir: string,
): { file: string; frame: number } {
    const file = path.join(outDir, 'resume.state');
    fs.copyFileSync(k.kept, file);
    return { file, frame: k.frame };
}

/** A resumed run's log covers only its stretch, so it goes beside the full run's. */
export const logNameFor = (resumeFrom: number | undefined) =>
    resumeFrom === undefined
        ? 'bizhawk-log.txt'
        : `bizhawk-log-from-${snapshotName(resumeFrom)}.txt`;

/** Whether the script's log has a heartbeat past frame 0. */
export function passedFrame0(log: string): boolean {
    return log
        .split(/\r?\n/)
        .some(
            line =>
                line.startsWith(HEARTBEAT_PREFIX) &&
                /^[1-9]/.test(line.slice(HEARTBEAT_PREFIX.length)),
        );
}

/*
 * A read once BizHawk has already failed (stalled, exited): one that can't be made is an error
 * like any other, so the failed BizHawk is still stopped, never "left running".
 */
async function afterFailure<T>(read: Promise<T>): Promise<T> {
    try {
        return await read;
    } catch (e) {
        if (e instanceof LostSightError) throw new Error(e.message, { cause: e });
        throw e;
    }
}

/** Why a run whose log stopped growing stalled. */
async function stalledError(host: BizhawkHost, logFile: string, startHint?: string) {
    const log = await afterFailure(textOf(host, logFile));
    const last = log.trim().split('\n').pop();
    const hint = startHint && !passedFrame0(log) ? startHint : '';
    return new Error(`BizHawk stopped advancing (its log ends "${last}"); stopped it${hint}`);
}

/**
 * Waits for the script's done.txt; throws if BizHawk never starts, stalls, exits or overruns,
 * and a LostSightError when the run can't be watched any more (BizHawk is then left running).
 */
export async function waitForDone(
    host: BizhawkHost,
    pid: number,
    outDir: string,
    limits: {
        timeoutMs: number;
        /** what to add when a run stalls before its first heartbeat past frame 0 */
        startHint?: string;
    },
): Promise<void> {
    const { timeoutMs, startHint } = limits;
    const started = host.now();
    const deadline = started + timeoutMs;
    const logFile = path.join(outDir, 'log.txt');
    let [logSize, grewAt] = [-1, started];
    const doneFile = path.join(outDir, 'done.txt');
    for (pullOrLost(host, outDir); (await sizeOf(host, doneFile)) === undefined;) {
        const size = (await sizeOf(host, logFile)) ?? -1;
        guard(
            !(size < 0) || !(host.now() - started > STARTUP_MS),
            'BizHawk never started the script (a dialog waiting?); stopped it',
        );
        if (size !== logSize) [logSize, grewAt] = [size, host.now()];
        if (size >= 0 && host.now() - grewAt > STALL_MS)
            throw await stalledError(host, logFile, startHint);
        if (!aliveOrLost(host, pid)) {
            /* what a remote BizHawk wrote before it exited */
            pullOrLost(host, outDir);
            /* the script exits right after done.txt, so a finished run can exit after the loop's
               done check: two finished runs read as early exits on 2026-12-08 */
            if ((await afterFailure(sizeOf(host, doneFile))) !== undefined) return;
            /* looked at again: a log written just before the exit is the one to name */
            throw new Error(
                (await afterFailure(sizeOf(host, logFile))) !== undefined
                    ? `BizHawk exited early; its log: ${logFile}`
                    : `BizHawk exited and the script wrote no log in ${outDir}: rerun it, and if it repeats, open the movie in EmuHawk by hand to see why`,
            );
        }
        guard(!(host.now() > deadline), `BizHawk ran past ${timeoutMs} ms; stopped it`);
        await host.sleep(POLL_MS);
        pullOrLost(host, outDir);
    }
}

/** A BizHawk the tool started: its run folder (named by the run's id) and its Windows PID. */
interface StartedRun {
    id: string;
    outDir: string;
    pid: number;
}

/** Copies the run's inputs, writes its script and starts BizHawk on them. */
function startRun(
    opts: BizhawkRunOptions,
    version: string,
    kept: ReturnType<typeof keptResumeState>,
): { run: StartedRun; inputs: string[] } {
    const { host } = opts;
    const bizhawk = ensureBizhawk(host, version, opts.console.config);
    const id = `${wallClockMs()}`;
    const outDir = path.join(host.gameslateDir(), 'runs', id);
    fs.mkdirSync(outDir, { recursive: true });
    const resume = kept && copyKept(kept, outDir);
    /*
     * The movie and the game are copied for the run and deleted after: the movie is someone
     * else's work, the game the player's, and BizHawk 2.2.1 opened a \\wsl.localhost ROM but never
     * showed its window. They go no further than the machine BizHawk runs on: Windows here, or
     * with --host pc the maintainer's own PC (files 600, folder 700), whose run folder is deleted
     * after (remote-run.ts; the BIOS stays in its BizHawk's Firmware/, as on Windows).
     */
    const movie = path.join(outDir, 'movie.bk2');
    fs.copyFileSync(opts.moviePath, movie);
    const game = opts.console.copyGame(opts.game, outDir);
    const lua = path.join(outDir, 'snapshots.lua');
    fs.writeFileSync(
        lua,
        opts.console.script(
            host.windowsPath(outDir),
            opts.frames,
            resume && { stateFile: host.windowsPath(resume.file), frame: resume.frame },
        ),
    );
    host.remote?.push(outDir, bizhawk);
    const pid = host.start(
        host.windowsPath(path.join(bizhawk, 'EmuHawk.exe')),
        [
            `--movie=${host.windowsPath(movie)}`,
            `--lua=${host.windowsPath(lua)}`,
            host.windowsPath(game.open),
        ],
        host.windowsPath(bizhawk),
        outDir,
    );
    writeRunRecord(outDir, { snapshotDir: opts.snapshotDir, resumeFrom: opts.resumeFrom, pid });
    return {
        run: { id, outDir, pid },
        inputs: [movie, ...game.copies, ...(resume ? [resume.file] : [])],
    };
}

/** What became of BizHawk when the command stopped: left playing, stopped, or not known to be. */
export type RunStatus = 'running' | 'stopped' | 'unknown';

/**
 * Where a started run is and what to do about it, for when this command stops before the run
 * does: a lost WSL interop call (2026-12-07) once ended the command while BizHawk played on.
 */
export function runNote(host: BizhawkHost, run: StartedRun, status: RunStatus): string {
    const where = `BizHawk run ${run.id} (${machineOf(host)} PID ${run.pid}) writes to ${host.windowsPath(run.outDir)}`;
    switch (status) {
        case 'running':
            return `${where} and was left running: once done.txt is there, the same command with --collect ${run.id} files its snapshots; to stop it instead: ${stopHintFor(host, run.pid)}`;
        /* a stopped run writes no done.txt, and keepTaken has filed what it took */
        case 'stopped':
            return `${where}; it was stopped`;
        case 'unknown':
            return `${where}; it may still be running: ${stopHintFor(host, run.pid)}`;
    }
}

/** The finished run's log beside its snapshots, then the snapshots; refuses a run whose script failed. */
export async function fileFinishedRun(
    host: BizhawkHost,
    console: BizhawkConsole,
    run: { outDir: string; snapshotDir: string; logName: string },
): Promise<Map<number, string>> {
    const log = await textOf(host, path.join(run.outDir, 'log.txt'));
    const scriptError = /^error (.*)$/m.exec(log)?.[1];
    guard(!scriptError, `BizHawk's script failed: ${scriptError}`);
    fs.mkdirSync(run.snapshotDir, { recursive: true });
    fs.writeFileSync(path.join(run.snapshotDir, run.logName), log);
    return fileSnapshots(host, console, run, snapshotFrames(log));
}

/* a failed run's own files settled: a failure to is a note on the run's error, which it can't hide */
export async function settleAfterFailure(
    host: BizhawkHost,
    console: BizhawkConsole,
    outDir: string,
    over: boolean,
): Promise<string> {
    try {
        await console.settleRunFiles?.(host, outDir, over);
        return '';
    } catch (e) {
        /* Recovered: the run's result stands, with this note appended saying its files weren't settled. */
        return `; couldn't settle the run's own files in ${host.windowsPath(outDir)}: ${errorText(e)}`;
    }
}

/** Plays the movie in BizHawk to each frame; the snapshot folders, by frame. */
export async function runBizhawkMovie(opts: BizhawkRunOptions): Promise<Map<number, string>> {
    const { host } = opts;
    const origin = movieOrigin(opts.header);
    const version = opts.bizhawkVersion ?? bizhawkVersionFor(origin.version);
    opts.log(`movie made on BizHawk ${origin.version} (${origin.core}); replaying on ${version}`);
    const kept = keptResumeState(opts);
    refuseBesideEmuHawk(host);
    const { run, inputs } = startRun(opts, version, kept);
    /* said now, so a command killed outright still leaves the way back on screen */
    opts.log(`BizHawk ${version} running: ${runNote(host, run, 'running')}`);
    const filing = {
        outDir: run.outDir,
        snapshotDir: opts.snapshotDir,
        logName: logNameFor(opts.resumeFrom),
    };
    let status: RunStatus = 'running';
    try {
        try {
            await waitForDone(host, run.pid, run.outDir, {
                timeoutMs: opts.timeoutMs,
                startHint: opts.console.startHint,
            });
        } catch (e) {
            /* lost sight of, BizHawk may be fine: it keeps playing, and keeps the inputs it reads */
            if (e instanceof LostSightError) throw e;
            const stopNote = await cleanupRun(host, run, inputs, false);
            status = stopNote === '' ? 'stopped' : 'unknown';
            const settleNote = await settleAfterFailure(
                host,
                opts.console,
                run.outDir,
                status === 'stopped',
            );
            const filed = await keepTaken(host, opts.console, filing).catch(
                (k: unknown) =>
                    ` (couldn't file the snapshots it took: ${errorText(k)}; --collect ${run.id} files them)`,
            );
            throw new Error(`${errorText(e)}${stopNote}${settleNote}${filed}`, { cause: e });
        }
        try {
            await cleanupRun(host, run, inputs, true);
        } catch (e) {
            /* a remote run's files not fetched: any dump fetched so far goes all the same */
            const settleNote = await settleAfterFailure(host, opts.console, run.outDir, true);
            throw new Error(`${errorText(e)}${settleNote}`, { cause: e });
        }
        status = 'stopped';
        await opts.console.settleRunFiles?.(host, run.outDir, true);
        return await fileFinishedRun(host, opts.console, filing);
    } catch (e) {
        throw new Error(`${errorText(e)}\n${runNote(host, run, status)}`, { cause: e });
    }
}
