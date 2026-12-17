import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deadlineIn, monotonicMs } from '@gameslate/sources';
import type { ConsoleMemory } from '@gameslate/sources';
import { PSX_RAM_BYTES, psxPlatform } from '@gameslate/sources/consoles/psx';
import { openConsole } from '../common/console-attach.js';
import { portOf, retroArchCommand } from '../common/retroarch-command.js';
import {
    coreFpsFromLog,
    planPsxAttract,
    psxSnapshotRoot,
    writePsxRunRecord,
    writePsxSample,
    type PsxWatch,
} from './psx-attract.js';
import { samplePsxAttract, type PsxHost } from './psx-attract-run.js';

/*
 * A PlayStation disc in RetroArch with the pcsx_rearmed core, for `drive attract`. pcsx_rearmed
 * has a built-in HLE BIOS, so no console BIOS is needed (none is on this machine, and one is
 * copyrighted: never download it); the HLE BIOS boots most games, not all. RetroArch runs here
 * natively, so the console's RAM is read through /proc by the psx platform's own attach.
 */

const WORK_DIR = path.join(os.homedir(), '.cache', 'gameslate', 'retroarch-psx');
const SHOTS_DIR = path.join(WORK_DIR, 'shots');
const RAM_BASE = 0x80000000n;
/** the only PlayStation core here that boots without a BIOS file */
const HLE_CORE = /^pcsx_rearmed_libretro\.so$/;
const STARTUP_TIMEOUT_MS = 60_000;
const SCREENSHOT_TIMEOUT_MS = 10_000;
const EXIT_TIMEOUT_MS = 5000;
const FILE_POLL_MS = 100;

const cfg = (entries: Readonly<Record<string, string>>) =>
    Object.entries(entries)
        .map(([k, v]) => `${k} = "${v}"\n`)
        .join('');

/**
 * RetroArch's config for an unattended run: network commands on, nothing saved or loaded by
 * itself, no audio, the core's own frame rate kept by RetroArch's frame limiter rather than by
 * vsync or audio (there is neither here), screenshots of the core's frame as it drew it, and
 * none of the player's RetroArch history touched.
 */
export function psxRetroArchConfig(workDir: string, port: number): string {
    return cfg({
        network_cmd_enable: 'true',
        network_cmd_port: String(port),
        network_remote_enable: 'false',
        savefile_directory: path.join(workDir, 'saves'),
        savestate_directory: path.join(workDir, 'states'),
        screenshot_directory: path.join(workDir, 'shots'),
        system_directory: path.join(workDir, 'system'),
        core_options_path: path.join(workDir, 'core-options.cfg'),
        global_core_options: 'true',
        game_specific_options: 'false',
        savestate_auto_load: 'false',
        savestate_auto_save: 'false',
        rewind_enable: 'false',
        run_ahead_enabled: 'false',
        audio_driver: 'null',
        video_vsync: 'false',
        vrr_runloop_enable: 'true',
        pause_nonactive: 'false',
        video_fullscreen: 'false',
        config_save_on_exit: 'false',
        auto_screenshot_filename: 'false',
        video_gpu_screenshot: 'false',
        notification_show_screenshot: 'false',
        history_list_enable: 'false',
    });
}

/** The core's options: the HLE BIOS, chosen rather than fallen back to. */
export const PSX_CORE_OPTIONS = cfg({ pcsx_rearmed_bios: 'HLE' });

function writeWorkDir(port: number): string {
    for (const dir of ['saves', 'states', 'shots', 'system'])
        fs.mkdirSync(path.join(WORK_DIR, dir), { recursive: true });
    fs.writeFileSync(path.join(WORK_DIR, 'core-options.cfg'), PSX_CORE_OPTIONS);
    const config = path.join(WORK_DIR, 'retroarch.cfg');
    fs.writeFileSync(config, psxRetroArchConfig(WORK_DIR, port));
    return config;
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const exited = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;

const HASH_CHUNK_BYTES = 1 << 20;

/** The sha1 of a file, read in chunks (a disc's data track is hundreds of MB). */
export function sha1OfFile(file: string): string {
    const hash = crypto.createHash('sha1');
    const fd = fs.openSync(file, 'r');
    try {
        const chunk = Buffer.alloc(HASH_CHUNK_BYTES);
        for (;;) {
            const n = fs.readSync(fd, chunk, 0, HASH_CHUNK_BYTES, null);
            if (n === 0) return hash.digest('hex');
            hash.update(chunk.subarray(0, n));
        }
    } finally {
        fs.closeSync(fd);
    }
}

/** Keeps why `child` failed to spawn (a wrong path, not executable): without a listener its
 * 'error' would end drive unexplained. */
export function spawnErrorOf(child: ChildProcess): () => Error | null {
    let error: Error | null = null;
    child.on('error', e => {
        error = e;
    });
    return () => error;
}

/** Sends `signal` to process (group) `pid`; false when it has gone already (ESRCH), any other
 * failure thrown. */
export function signalUnlessGone(
    pid: number,
    signal: NodeJS.Signals,
    kill: (pid: number, signal: NodeJS.Signals) => void = (p, s) => process.kill(p, s),
): boolean {
    try {
        kill(pid, signal);
        return true;
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ESRCH') return false;
        throw e;
    }
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/* the last chunk of every PNG: length 0, "IEND", its CRC */
const PNG_IEND = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

/** Whether `png` is a PNG written to its end (its IEND chunk last), not one half written. */
export function isWholePng(png: Uint8Array): boolean {
    const bytes = Buffer.from(png);
    return (
        bytes.length >= PNG_SIGNATURE.length + PNG_IEND.length &&
        bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE) &&
        bytes.subarray(bytes.length - PNG_IEND.length).equals(PNG_IEND)
    );
}

/**
 * Whether RetroArch's log says its network commands listen on `port`: 'up' once it says so,
 * null before; throws when it says it couldn't (another program holds the port).
 */
export function commandPortFromLog(log: string, port: number): 'up' | null {
    const failed = /^\[ERROR\] \[NetCMD\][^\n]*/m.exec(log);
    if (failed) throw new Error(`RetroArch's network commands didn't start: ${failed[0]}`);
    return log.includes(`[NetCMD] bringing_up_command_interface_at_port ${port}.`) ? 'up' : null;
}

/** Refuses a UDP `port` some other program holds: a command sent there would reach it (another
 * RetroArch, paused by our FRAMEADVANCE), not the one we launch. */
export async function refuseTakenPort(port: number): Promise<void> {
    const socket = dgram.createSocket('udp4');
    try {
        await new Promise<void>((resolve, reject) => {
            socket.once('error', reject);
            socket.bind(port, resolve);
        });
    } catch (cause) {
        throw new Error(`UDP port ${port} is taken (another RetroArch?): give --port <free port>`, {
            cause,
        });
    } finally {
        socket.close();
    }
}

/** The console's RAM through its `memory`, and a watched value read little-endian from it. */
export function psxReads(memory: ConsoleMemory): Pick<PsxHost, 'readRam' | 'peek'> {
    const read = (address: bigint, size: number) => {
        const bytes = memory.read(address, size);
        if (!bytes) throw new Error(`can't read 0x${address.toString(16)} in the console's RAM`);
        return Buffer.from(bytes.data);
    };
    return {
        readRam: () => read(RAM_BASE, PSX_RAM_BYTES),
        peek: (w: PsxWatch) => read(BigInt(w.address), w.size).readUIntLE(0, w.size),
    };
}

/** One RetroArch playing the disc, from launch to its close (by its own PID's group). */
class PsxRetroArch {
    /** why spawning failed, once it has */
    private readonly spawnError: () => Error | null;

    private constructor(
        readonly child: ChildProcess,
        readonly logFile: string,
        readonly port: number,
    ) {
        this.spawnError = spawnErrorOf(child);
    }

    static launch(retroarch: string, core: string, disc: string, port: number): PsxRetroArch {
        const config = writeWorkDir(port);
        const logFile = path.join(WORK_DIR, 'retroarch.log');
        const out = fs.openSync(logFile, 'w');
        /* its own process group, so closing it reaches anything it started */
        const child = spawn(retroarch, ['--config', config, '-L', core, '--verbose', disc], {
            cwd: WORK_DIR,
            detached: true,
            stdio: ['ignore', out, out],
        });
        fs.closeSync(out);
        return new PsxRetroArch(child, logFile, port);
    }

    get pid(): number {
        if (this.child.pid === undefined)
            throw new Error(`RetroArch didn't start (see ${this.logFile})`);
        return this.child.pid;
    }

    checkAlive(): void {
        const failed = this.spawnError();
        if (failed) throw new Error(`RetroArch didn't start: ${failed.message}`, { cause: failed });
        if (exited(this.child)) throw new Error(`RetroArch exited (see ${this.logFile})`);
    }

    /** The core's frame rate once it has started, and when: `at` on the monotonic clock, the
     * host's, and `date` the time of day; by then its network commands listen on our port, as
     * its log says. */
    async coreStarted(): Promise<{ fps: number; at: number; date: Date }> {
        const passed = deadlineIn(STARTUP_TIMEOUT_MS);
        while (!passed()) {
            this.checkAlive();
            const log = fs.readFileSync(this.logFile, 'utf8');
            const fps = coreFpsFromLog(log);
            const port = commandPortFromLog(log, this.port);
            if (fps !== null && port === 'up') return coreStart(fps);
            await sleep(FILE_POLL_MS);
        }
        throw new Error(
            `the core didn't start in ${STARTUP_TIMEOUT_MS / 1000} s (see ${this.logFile})`,
        );
    }

    async command(text: string): Promise<void> {
        await retroArchCommand(text, { port: this.port });
    }

    /** SCREENSHOT, and the PNG once RetroArch has written it whole. */
    async screenshot(): Promise<Buffer> {
        for (const old of fs.readdirSync(SHOTS_DIR)) fs.rmSync(path.join(SHOTS_DIR, old));
        await this.command('SCREENSHOT');
        let lastSize = -1;
        const passed = deadlineIn(SCREENSHOT_TIMEOUT_MS);
        while (!passed()) {
            await sleep(FILE_POLL_MS);
            const [png] = fs.readdirSync(SHOTS_DIR).filter(f => f.endsWith('.png'));
            const file = png && path.join(SHOTS_DIR, png);
            const size = file ? fs.statSync(file).size : -1;
            if (file && size > 0 && size === lastSize) {
                const png = fs.readFileSync(file);
                if (isWholePng(png)) return png;
            }
            lastSize = size;
        }
        throw new Error(`RetroArch wrote no screenshot in ${SCREENSHOT_TIMEOUT_MS / 1000} s`);
    }

    /** Ends RetroArch and what it started; a group gone already is closed. */
    async close(): Promise<void> {
        const pid = this.child.pid;
        if (pid === undefined || exited(this.child)) return;
        if (!signalUnlessGone(-pid, 'SIGCONT') || !signalUnlessGone(-pid, 'SIGTERM')) return;
        const passed = deadlineIn(EXIT_TIMEOUT_MS);
        while (!exited(this.child) && !passed()) await sleep(FILE_POLL_MS);
        if (!exited(this.child)) signalUnlessGone(-pid, 'SIGKILL');
    }
}

/** A core started now at `fps`: `at` on the monotonic clock, as the run's host keeps time (a
 * wall clock's step would skip frames), and `date` the time of day its snapshot folder is named by. */
export function coreStart(fps: number): { fps: number; at: number; date: Date } {
    return { fps, at: monotonicMs(), date: new Date() };
}

function hostFor(ra: PsxRetroArch, memory: ConsoleMemory): PsxHost {
    const reads = psxReads(memory);
    /* a read that fails because RetroArch has gone says so, not "can't read" */
    const alive =
        <A extends unknown[], R>(f: (...args: A) => R) =>
        (...args: A): R => {
            try {
                return f(...args);
            } catch (e) {
                ra.checkAlive();
                throw e;
            }
        };
    return {
        now: monotonicMs,
        sleep,
        command: text => ra.command(text),
        readRam: alive(reads.readRam),
        frozen: run => {
            if (!signalUnlessGone(ra.pid, 'SIGSTOP')) {
                ra.checkAlive();
                throw new Error(`RetroArch (process ${ra.pid}) has gone`);
            }
            try {
                return run();
            } finally {
                signalUnlessGone(ra.pid, 'SIGCONT');
            }
        },
        peek: alive(reads.peek),
        screenshot: () => ra.screenshot(),
        checkAlive: () => ra.checkAlive(),
    };
}

/** `drive attract <disc> <frames> …` for a PlayStation disc; the exit code. */
export async function runPsxAttract(run: {
    disc: string;
    length: string;
    flags: ReadonlyMap<string, string>;
    log: (line: string) => void;
}): Promise<number> {
    const plan = planPsxAttract(run.length, run.flags);
    if (!HLE_CORE.test(path.basename(plan.core)))
        throw new Error(
            `${path.basename(plan.core)}: only pcsx_rearmed boots a disc without a BIOS file (its HLE BIOS)`,
        );
    const disc = path.resolve(run.disc);
    const image = psxPlatform.identify([disc]);
    if (!image) throw new Error(`${run.disc} isn't a PlayStation disc (.cue, .m3u, .bin, .iso)`);
    const port = portOf(run.flags);
    await refuseTakenPort(port);
    const ra = PsxRetroArch.launch(plan.retroarch, plan.core, disc, port);
    let closeConsole = () => {};
    try {
        const started = await ra.coreStarted();
        const opened = await openConsole(ra.pid);
        closeConsole = opened.close;
        if (opened.memory.buildId !== image.buildId)
            throw new Error(`RetroArch runs ${opened.memory.buildId}, not ${image.buildId}`);
        const root = psxSnapshotRoot(image.buildId, plan.core, started.date);
        writePsxRunRecord(root, {
            buildId: image.buildId,
            dataTrackSha1: sha1OfFile(image.path),
            core: plan.core,
            fps: started.fps,
            plan,
        });
        run.log(`${image.buildId} at ${started.fps} fps: snapshots in ${root}`);
        await samplePsxAttract(plan, {
            host: hostFor(ra, opened.memory),
            fps: started.fps,
            startedAt: started.at,
            file: sample => {
                const dir = writePsxSample(root, sample);
                process.stdout.write(`${sample.frame}\t${dir}\n`);
            },
        });
        return 0;
    } finally {
        try {
            closeConsole();
        } finally {
            await ra.close();
        }
    }
}
