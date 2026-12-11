import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { encodePng } from '@gameslate/sources';
import { findViCurrIfSet, readScreen } from '@gameslate/sources/consoles';
import {
    type Watch,
    HEARTBEAT_PREFIX,
    bizhawkVersionFor,
    movieOrigin,
    snapshotLua,
    snapshotName,
    windowsPath,
} from './bizhawk.js';
import { type Poke, markPokedSnapshots } from './poke.js';
import { rdramMemory } from './retroarch-state.js';
import { ensureBizhawk } from './bizhawk-install.js';
import {
    LostSightError,
    type RunFiles,
    type RunReader,
    bytesOf,
    copyOf,
    nodeRunFiles,
    sizeOf,
    textOf,
    writeRunRecord,
} from '../common/run-files.js';
import {
    killWindowsProcess,
    localAppData,
    startWindowsProgram,
    windowsProcessAlive,
    windowsProcessesNamed,
    wslDistro,
} from '../common/windows-host.js';

/* the run's API in one place for drive.ts, m64-run.ts and the tests */
export { LostSightError, nodeRunFiles, ensureBizhawk };

/*
 * `drive tas --emulator bizhawk`: one BizHawk run plays the movie and leaves its outputs in a
 * folder on Windows; they're then filed as snapshots like RetroArch's (rdram.bin, screen.png,
 * plus BizHawk's own state). BizHawk lives in %LOCALAPPDATA%\GameSlate\emulators\BizHawk-<v>.
 */

/** What the run needs from the host; tests swap in fakes. */
export interface BizhawkHost {
    /** a folder Windows can write and WSL can read (under %LOCALAPPDATA%\GameSlate) */
    gameslateDir: () => string;
    windowsPath: (linuxPath: string) => string;
    /** TASEmulators/BizHawk's release for a tag, as GitHub's API returns it */
    release: (tag: string) => unknown;
    /** downloads a zip and unpacks it into `dir` */
    install: (url: string, dir: string) => void;
    start: (exe: string, args: readonly string[], workingDir: string) => number;
    alive: (pid: number) => boolean;
    kill: (pid: number) => void;
    /** the PIDs of every EmuHawk running on Windows */
    running: () => number[];
    sleep: (ms: number) => Promise<void>;
    now: () => number;
    /** reads the run's folder while BizHawk writes it */
    files: RunFiles;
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

export const windowsBizhawkHost: BizhawkHost = {
    gameslateDir: () => path.join(localAppData(), 'GameSlate'),
    windowsPath: p => windowsPath(p, wslDistro()),
    release: tag => {
        const json: unknown = JSON.parse(
            execFileSync('gh', ['api', `repos/TASEmulators/BizHawk/releases/tags/${tag}`], {
                encoding: 'utf8',
            }),
        );
        return json;
    },
    install: (url, dir) => {
        const zip = `${dir}.zip`;
        execFileSync('curl', ['-sSfL', '-o', zip, url]);
        fs.mkdirSync(dir, { recursive: true });
        execFileSync('unzip', ['-q', '-o', zip, '-d', dir]);
        fs.rmSync(zip);
    },
    start: startWindowsProgram,
    alive: windowsProcessAlive,
    kill: killWindowsProcess,
    running: () => windowsProcessesNamed('EmuHawk'),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    now: () => Date.now(),
    files: nodeRunFiles,
};

export interface BizhawkRunOptions {
    host: BizhawkHost;
    header: ReadonlyMap<string, string>;
    moviePath: string;
    rom: string;
    frames: readonly number[];
    /** a BizHawk to use instead of the one the movie's version calls for */
    bizhawkVersion?: string;
    /** values whose every change (and the movie's end) gets a snapshot too */
    watches?: readonly Watch[];
    snapshotDir: string;
    /** a frame an earlier, stopped run kept a snapshot of: play on from its state */
    resumeFrom?: number;
    /** where that snapshot is, if not in snapshotDir (a poked run resumes from the game's own) */
    resumeDir?: string;
    /** writes into RDRAM at set frames (poke.ts); their snapshots are marked */
    pokes?: readonly Poke[];
    log: (line: string) => void;
    /** how long the whole run may take */
    timeoutMs: number;
}

const POLL_MS = 2000;
const RDRAM_BYTES = 0x800000;
const OS_ROM_BASE_AT = 0x308;
const OS_ROM_BASE = 0xb0000000;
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
/* named when a run stalls before its heartbeat passes frame 0 */
const FRAME_0_HINT =
    '. It never passed frame 0: if the movie asks for the dynarec (Core 2), which sits there on Windows 11 24H2, try --cpu interpreter';
/* how long a stopped BizHawk gets to exit and release its files */
const EXIT_WAIT_MS = 30 * 1000;

/** One frame filed: its folder, and whether its RAM was the empty RAM of a console reset. */
export interface FiledSnapshot {
    dir: string;
    reset: boolean;
}

/** Files one frame's BizHawk outputs as a snapshot: rdram.bin, screen.png (from RDRAM), bizhawk.state. */
export async function fileSnapshot(
    r: RunReader,
    outDir: string,
    frame: number,
    snapshotDir: string,
): Promise<FiledSnapshot> {
    const dir = path.join(snapshotDir, snapshotName(frame));
    fs.mkdirSync(dir, { recursive: true });
    const rdram = await bytesOf(r, path.join(outDir, `${frame}.rdram`));
    /* a movie that resets the console (Banjo-Kazooie's 100%, 3260M) dumps the emulator's cleared
     * RAM on that frame: all zeros, before boot writes osRomBase */
    const reset = rdram.length === RDRAM_BYTES && rdram.every(b => b === 0);
    /* osRomBase, which the boot code leaves in every game: a misread dump fails here, not later */
    if (
        !reset &&
        (rdram.length !== RDRAM_BYTES || rdram.readUInt32BE(OS_ROM_BASE_AT) !== OS_ROM_BASE)
    ) {
        throw new Error(`frame ${frame}'s RDRAM dump isn't the console's RAM (osRomBase missing)`);
    }
    fs.writeFileSync(path.join(dir, 'rdram.bin'), rdram);
    const memory = rdramMemory(rdram);
    /* boot's first frames have no video context yet: BizHawk's own bizhawk.png still shows them */
    const viCurr = reset ? undefined : findViCurrIfSet(memory);
    if (viCurr !== undefined) {
        fs.writeFileSync(path.join(dir, 'screen.png'), encodePng(readScreen(memory, viCurr)));
    }
    for (const [from, to] of [
        [`${frame}.state`, 'bizhawk.state'],
        [`${frame}.png`, 'bizhawk.png'],
    ] as const) {
        const src = path.join(outDir, from);
        if ((await sizeOf(r, src)) !== undefined) await copyOf(r, src, path.join(dir, to));
    }
    return { dir, reset };
}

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
        `EmuHawk is already running (Windows PID ${pids.join(', ')}): close it first, or if it is a hung run of ours, Stop-Process -Id ${pids.join(',')}`,
    );
}

/**
 * Stops BizHawk and deletes the run's inputs. For a run that failed, a BizHawk it couldn't stop
 * comes back as a note for the run's own error, never as an error of its own: thrown, it
 * replaced why the run stopped and skipped filing the snapshots taken (review, 2026-12-05).
 */
export async function cleanupRun(
    host: BizhawkHost,
    pid: number,
    inputs: readonly string[],
    finished: boolean,
): Promise<string> {
    let note = '';
    try {
        if (host.alive(pid)) host.kill(pid);
    } catch (e) {
        /* snapshots.lua calls client.exit() right after done.txt; don't lose the run if
         * Stop-Process raced BizHawk's own exit */
        if (!finished)
            note = `; couldn't stop BizHawk (Windows PID ${pid}; it may still be running: Stop-Process -Id ${pid}): ${errorText(e)}`;
    }
    try {
        /* Windows keeps a stopped process's files locked until it has exited: deleting the ROM
         * copy before then threw EACCES, which hid why the run stopped (2026-12-03) */
        for (let waited = 0; host.alive(pid) && waited < EXIT_WAIT_MS; waited += POLL_MS)
            await host.sleep(POLL_MS);
    } catch {
        /* interop is down (the same failure that stopped Stop-Process): stop waiting, still delete */
    }
    for (const f of inputs) fs.rmSync(f, { force: true });
    return note;
}

/** Files each frame the script snapshotted; the folders, by frame. */
async function fileSnapshots(
    r: RunReader,
    outDir: string,
    frames: readonly number[],
    snapshotDir: string,
): Promise<Map<number, string>> {
    const snapshots = new Map<number, string>();
    let resets = 0;
    for (const frame of frames) {
        const filed = await fileSnapshot(r, outDir, frame, snapshotDir);
        snapshots.set(frame, filed.dir);
        if (filed.reset) resets++;
    }
    /* a reset is a frame or two; every dump empty means the script read the wrong memory */
    if (snapshots.size > 0 && resets === snapshots.size)
        throw new Error(
            `every RDRAM dump of this run is empty (${resets}): the script read the wrong memory`,
        );
    markPokedSnapshots(snapshotDir, snapshots);
    return snapshots;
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
    outDir: string,
    snapshotDir: string,
    logName: string,
): Promise<string> {
    const logFile = path.join(outDir, 'log.txt');
    if ((await sizeOf(host, logFile)) === undefined) return '';
    const log = await textOf(host, logFile);
    const frames = snapshotFrames(log);
    if (frames.length === 0) return '';
    await fileSnapshots(host, outDir, frames, snapshotDir);
    /* the log of every watched change is the evidence for the snapshots kept beside it */
    fs.writeFileSync(path.join(snapshotDir, logName), log);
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
    if (!fs.existsSync(kept))
        throw new Error(`no kept snapshot of frame ${frame} to resume from (${kept})`);
    const before = opts.frames.filter(f => f <= frame);
    if (before.length > 0)
        throw new Error(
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
    while ((await sizeOf(host, doneFile)) === undefined) {
        const size = (await sizeOf(host, logFile)) ?? -1;
        if (size < 0 && host.now() - started > STARTUP_MS)
            throw new Error('BizHawk never started the script (a dialog waiting?); stopped it');
        if (size !== logSize) [logSize, grewAt] = [size, host.now()];
        if (size >= 0 && host.now() - grewAt > STALL_MS)
            throw await stalledError(host, logFile, startHint);
        if (!aliveOrLost(host, pid)) {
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
        if (host.now() > deadline) throw new Error(`BizHawk ran past ${timeoutMs} ms; stopped it`);
        await host.sleep(POLL_MS);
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
    const bizhawk = ensureBizhawk(host, version);
    const id = `${Date.now()}`;
    const outDir = path.join(host.gameslateDir(), 'runs', id);
    fs.mkdirSync(outDir, { recursive: true });
    const resume = kept && copyKept(kept, outDir);
    /*
     * The movie and the ROM are copied for the run and deleted after: the movie is someone
     * else's work, the ROM the player's, and BizHawk 2.2.1 opened a \\wsl.localhost ROM but never
     * showed its window. The copies never leave this machine.
     */
    const movie = path.join(outDir, 'movie.bk2');
    fs.copyFileSync(opts.moviePath, movie);
    const rom = path.join(outDir, `rom${path.extname(opts.rom)}`);
    fs.copyFileSync(opts.rom, rom);
    const lua = path.join(outDir, 'snapshots.lua');
    fs.writeFileSync(
        lua,
        snapshotLua(host.windowsPath(outDir), opts.frames, opts.watches, {
            resume: resume && { stateFile: host.windowsPath(resume.file), frame: resume.frame },
            pokes: opts.pokes,
        }),
    );
    const pid = host.start(
        host.windowsPath(path.join(bizhawk, 'EmuHawk.exe')),
        [
            `--movie=${host.windowsPath(movie)}`,
            `--lua=${host.windowsPath(lua)}`,
            host.windowsPath(rom),
        ],
        host.windowsPath(bizhawk),
    );
    writeRunRecord(outDir, { snapshotDir: opts.snapshotDir, resumeFrom: opts.resumeFrom, pid });
    return {
        run: { id, outDir, pid },
        inputs: [movie, rom, ...(resume ? [resume.file] : [])],
    };
}

/** What became of BizHawk when the command stopped: left playing, stopped, or not known to be. */
export type RunStatus = 'running' | 'stopped' | 'unknown';

/**
 * Where a started run is and what to do about it, for when this command stops before the run
 * does: a lost WSL interop call (2026-12-07) once ended the command while BizHawk played on.
 */
export function runNote(host: BizhawkHost, run: StartedRun, status: RunStatus): string {
    const where = `BizHawk run ${run.id} (Windows PID ${run.pid}) writes to ${host.windowsPath(run.outDir)}`;
    switch (status) {
        case 'running':
            return `${where} and was left running: once done.txt is there, the same command with --collect ${run.id} files its snapshots; to stop it instead: Stop-Process -Id ${run.pid}`;
        /* a stopped run writes no done.txt, and keepTaken has filed what it took */
        case 'stopped':
            return `${where}; it was stopped`;
        case 'unknown':
            return `${where}; it may still be running: Stop-Process -Id ${run.pid}`;
    }
}

/** The finished run's log beside its snapshots, then the snapshots; refuses a run whose script failed. */
export async function fileFinishedRun(
    host: BizhawkHost,
    outDir: string,
    snapshotDir: string,
    logName: string,
): Promise<Map<number, string>> {
    const log = await textOf(host, path.join(outDir, 'log.txt'));
    const scriptError = /^error (.*)$/m.exec(log)?.[1];
    if (scriptError) throw new Error(`BizHawk's script failed: ${scriptError}`);
    fs.mkdirSync(snapshotDir, { recursive: true });
    fs.writeFileSync(path.join(snapshotDir, logName), log);
    return fileSnapshots(host, outDir, snapshotFrames(log), snapshotDir);
}

/** Plays the movie in BizHawk to each frame; the snapshot folders, by frame. */
export async function runBizhawkTas(opts: BizhawkRunOptions): Promise<Map<number, string>> {
    const { host } = opts;
    const origin = movieOrigin(opts.header);
    const version = opts.bizhawkVersion ?? bizhawkVersionFor(origin.version);
    opts.log(`movie made on BizHawk ${origin.version} (${origin.core}); replaying on ${version}`);
    const kept = keptResumeState(opts);
    refuseBesideEmuHawk(host);
    const { run, inputs } = startRun(opts, version, kept);
    /* said now, so a command killed outright still leaves the way back on screen */
    opts.log(`BizHawk ${version} running: ${runNote(host, run, 'running')}`);
    const logName = logNameFor(opts.resumeFrom);
    let status: RunStatus = 'running';
    try {
        try {
            await waitForDone(host, run.pid, run.outDir, {
                timeoutMs: opts.timeoutMs,
                startHint: FRAME_0_HINT,
            });
        } catch (e) {
            /* lost sight of, BizHawk may be fine: it keeps playing, and keeps the inputs it reads */
            if (e instanceof LostSightError) throw e;
            const stopNote = await cleanupRun(host, run.pid, inputs, false);
            status = stopNote === '' ? 'stopped' : 'unknown';
            const filed = await keepTaken(host, run.outDir, opts.snapshotDir, logName).catch(
                (k: unknown) =>
                    ` (couldn't file the snapshots it took: ${errorText(k)}; --collect ${run.id} files them)`,
            );
            throw new Error(`${errorText(e)}${stopNote}${filed}`, { cause: e });
        }
        await cleanupRun(host, run.pid, inputs, true);
        status = 'stopped';
        return await fileFinishedRun(host, run.outDir, opts.snapshotDir, logName);
    } catch (e) {
        throw new Error(`${errorText(e)}\n${runNote(host, run, status)}`, { cause: e });
    }
}
