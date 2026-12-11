import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

/** One RetroArch playing the disc, from launch to its close (by its own PID's group). */
class PsxRetroArch {
    private constructor(
        readonly child: ChildProcess,
        readonly logFile: string,
        readonly port: number,
    ) {}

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
        if (exited(this.child)) throw new Error(`RetroArch exited (see ${this.logFile})`);
    }

    /** The core's frame rate once it has started, and when (Date.now()). */
    async coreStarted(): Promise<{ fps: number; at: number }> {
        const deadline = Date.now() + STARTUP_TIMEOUT_MS;
        while (Date.now() < deadline) {
            this.checkAlive();
            const fps = coreFpsFromLog(fs.readFileSync(this.logFile, 'utf8'));
            if (fps !== null) return { fps, at: Date.now() };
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
        const deadline = Date.now() + SCREENSHOT_TIMEOUT_MS;
        while (Date.now() < deadline) {
            await sleep(FILE_POLL_MS);
            const [png] = fs.readdirSync(SHOTS_DIR).filter(f => f.endsWith('.png'));
            const file = png && path.join(SHOTS_DIR, png);
            const size = file ? fs.statSync(file).size : -1;
            if (file && size > 0 && size === lastSize) return fs.readFileSync(file);
            lastSize = size;
        }
        throw new Error(`RetroArch wrote no screenshot in ${SCREENSHOT_TIMEOUT_MS / 1000} s`);
    }

    async close(): Promise<void> {
        const pid = this.child.pid;
        if (pid === undefined || exited(this.child)) return;
        process.kill(-pid, 'SIGCONT');
        process.kill(-pid, 'SIGTERM');
        const deadline = Date.now() + EXIT_TIMEOUT_MS;
        while (!exited(this.child) && Date.now() < deadline) await sleep(FILE_POLL_MS);
        if (!exited(this.child)) process.kill(-pid, 'SIGKILL');
    }
}

function hostFor(ra: PsxRetroArch, memory: ConsoleMemory): PsxHost {
    const read = (address: bigint, size: number) => {
        const bytes = memory.read(address, size);
        if (!bytes) throw new Error(`can't read 0x${address.toString(16)} in the console's RAM`);
        return Buffer.from(bytes.data);
    };
    return {
        now: () => Date.now(),
        sleep,
        command: text => ra.command(text),
        readRam: () => read(RAM_BASE, PSX_RAM_BYTES),
        frozen: run => {
            process.kill(ra.pid, 'SIGSTOP');
            try {
                return run();
            } finally {
                process.kill(ra.pid, 'SIGCONT');
            }
        },
        peek: (w: PsxWatch) => read(BigInt(w.address), w.size).readUIntLE(0, w.size),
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
    const ra = PsxRetroArch.launch(plan.retroarch, plan.core, disc, portOf(run.flags));
    let closeConsole = () => {};
    try {
        const started = await ra.coreStarted();
        const opened = await openConsole(ra.pid);
        closeConsole = opened.close;
        if (opened.memory.buildId !== image.buildId)
            throw new Error(`RetroArch runs ${opened.memory.buildId}, not ${image.buildId}`);
        const root = psxSnapshotRoot(image.buildId, plan.core, new Date(started.at));
        writePsxRunRecord(root, {
            buildId: image.buildId,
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
        closeConsole();
        await ra.close();
    }
}
