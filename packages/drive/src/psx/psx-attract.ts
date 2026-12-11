import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PSX_RAM_BYTES } from '@gameslate/sources/consoles/psx';
import { frameDir, writeRamSnapshot } from '../common/snapshot-series.js';

/*
 * `drive attract <disc> <frames>` for a PlayStation disc: what the run samples, and how a sample
 * is filed. The run itself (psx-attract-run.ts) plays the disc in RetroArch with no input, so the
 * game shows its own attract demos, and at each sample pauses it and reads the console's RAM
 * through /proc, as the daemon's live path does (docs/emulator-driving.md, "PS1").
 *
 * RetroArch isn't stepped frame by frame here: it runs at the core's own rate (its frame limiter,
 * `vrr_runloop_enable`), and a sample's frame is the time the game has run since the core started
 * times that rate. A sample lands near its frame, not on it; sample.json keeps the clock it was
 * named by.
 */

/** KSEG0 and KSEG1, where a PlayStation program sees its 2 MB main RAM. */
const KSEG0 = 0x80000000;
const KSEG1 = 0xa0000000;
/** Longer than an hour of frames is a mistake, not an attract run (as the N64's attract). */
const MAX_FRAMES = 216_000;
const FLAGS: ReadonlySet<string> = new Set(['every', 'watch', 'retroarch', 'core', 'port']);

/** A value the run watches: a change of it takes a sample. */
export interface PsxWatch {
    /** as given: `0x800a1b2c:2` */
    spec: string;
    /** the KSEG0 address (a KSEG1 one is the same RAM) */
    address: number;
    size: 1 | 2 | 4;
}

/** One `0x8xxxxxxx:<1|2|4>`: in KSEG0 or KSEG1's 2 MB of RAM, aligned to its size. */
export function parsePsxWatch(spec: string): PsxWatch {
    const m = /^0x([0-9a-fA-F]{8}):([124])$/.exec(spec);
    if (!m?.[1] || !m[2]) throw new Error(`"${spec}" isn't 0x8xxxxxxx:<1|2|4>`);
    const raw = Number.parseInt(m[1], 16);
    const size = m[2] === '1' ? 1 : m[2] === '2' ? 2 : 4;
    const segment = raw >= KSEG1 ? KSEG1 : KSEG0;
    const offset = raw - segment;
    if (raw < KSEG0 || offset < 0 || offset + size > PSX_RAM_BYTES)
        throw new Error(`"${spec}" isn't in the PlayStation's 2 MB RAM (0x80000000-0x801fffff)`);
    if (offset % size !== 0)
        throw new Error(`"${spec}" isn't aligned to its size (the R3000A loads it from there)`);
    return { spec, address: KSEG0 + offset, size };
}

/** `--watch a,b,…`: each parsed, none twice. */
export function parsePsxWatches(list: string | undefined): PsxWatch[] {
    if (list === undefined) return [];
    const watches = list.split(',').map(parsePsxWatch);
    const addresses = new Set(watches.map(w => w.address));
    if (addresses.size !== watches.length)
        throw new Error(`--watch ${list} names one address twice`);
    return watches;
}

/** What one run does: how long, where it samples, what it watches, and with which RetroArch. */
export interface PsxAttractPlan {
    frames: number;
    /** the frames sampled by --every, in order */
    everyFrames: number[];
    watches: PsxWatch[];
    retroarch: string;
    core: string;
}

function positiveInt(what: string, value: string): number {
    if (!/^[1-9]\d*$/.test(value))
        throw new Error(`${what} ${value} isn't a whole number of frames`);
    return Number(value);
}

/** Reads the command's arguments into a plan, refusing what would snapshot nothing or misread. */
export function planPsxAttract(length: string, flags: ReadonlyMap<string, string>): PsxAttractPlan {
    const unknown = [...flags.keys()].find(f => !FLAGS.has(f));
    if (unknown)
        throw new Error(
            `--${unknown} isn't for a PlayStation disc: it takes --every, --watch, --retroarch, --core and --port`,
        );
    const frames = positiveInt('the length', length);
    if (frames > MAX_FRAMES) throw new Error(`${frames} frames is over an hour (${MAX_FRAMES})`);
    const every = flags.get('every');
    const step = every === undefined ? undefined : positiveInt('--every', every);
    if (step !== undefined && step > frames)
        throw new Error(`--every ${step} is longer than the run (${frames} frames)`);
    const everyFrames = step
        ? Array.from({ length: Math.floor(frames / step) }, (_, i) => (i + 1) * step)
        : [];
    const watches = parsePsxWatches(flags.get('watch'));
    if (everyFrames.length === 0 && watches.length === 0)
        throw new Error('this run would snapshot nothing: give --every or --watch');
    const retroarch = flags.get('retroarch');
    const core = flags.get('core');
    if (!retroarch || !core)
        throw new Error(
            'a PlayStation disc plays in RetroArch: give --retroarch <exe> --core <pcsx_rearmed_libretro.so>',
        );
    return { frames, everyFrames, watches, retroarch, core };
}

/** The core's frame rate, from RetroArch's log once the core has started; null before. */
export function coreFpsFromLog(log: string): number | null {
    const m = /\[Core\] Geometry: [^\n]*?FPS: ([0-9.]+)/.exec(log);
    const fps = m?.[1] ? Number(m[1]) : NaN;
    return Number.isFinite(fps) && fps > 0 ? fps : null;
}

/**
 * Where one run's snapshots go: never in a repo (they hold game data). A disc is named by its
 * build id (`SLUS-01040.1a2b3c4d`), as the plugins pin it; each run has its own folder, as its
 * samples land by the clock and two runs' frames don't line up.
 */
export function psxSnapshotRoot(buildId: string, core: string, startedAt: Date): string {
    const coreName = path.basename(core).replace(/_libretro\.[a-z]+$/, '');
    const stamp = startedAt
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d+Z$/, 'Z');
    return path.join(
        os.homedir(),
        '.cache',
        'gameslate',
        'snapshots',
        buildId,
        `attract-retroarch-${coreName}-${stamp}`,
    );
}

/** Why a sample was taken. */
export type SampleReason = 'every' | 'watch' | 'end';

/** One sample as filed: the RAM, the screen RetroArch shot with the game paused there, and how it came. */
export interface PsxSample {
    frame: number;
    ram: Uint8Array;
    screen: Buffer;
    reason: SampleReason;
    /** how long the game had run (paused time left out) when it was taken */
    runMs: number;
    /** each watched value then, unsigned */
    watched: Record<string, number>;
}

/** Files a sample under the run's root: ram.bin + ram.json, screen.png, sample.json. */
export function writePsxSample(root: string, sample: PsxSample): string {
    if (sample.ram.length !== PSX_RAM_BYTES)
        throw new Error(
            `a PlayStation snapshot holds ${PSX_RAM_BYTES} bytes, not ${sample.ram.length}`,
        );
    const dir = frameDir(root, sample.frame);
    writeRamSnapshot(dir, sample.ram, { platform: 'psx', byteOrder: 'little' });
    fs.writeFileSync(path.join(dir, 'screen.png'), sample.screen);
    const record = {
        frame: sample.frame,
        reason: sample.reason,
        runMs: sample.runMs,
        watched: sample.watched,
    };
    fs.writeFileSync(path.join(dir, 'sample.json'), `${JSON.stringify(record)}\n`);
    return dir;
}

/** What the run records beside its samples: the disc, the setup and the plan. */
export function writePsxRunRecord(
    root: string,
    run: {
        buildId: string;
        /** the sha1 of the disc image's data track, beside the build id the EXE gives */
        dataTrackSha1: string;
        core: string;
        fps: number;
        plan: PsxAttractPlan;
    },
): void {
    fs.mkdirSync(root, { recursive: true });
    const record = {
        buildId: run.buildId,
        dataTrackSha1: run.dataTrackSha1,
        core: path.basename(run.core),
        fps: run.fps,
        frames: run.plan.frames,
        every: run.plan.everyFrames[0] ?? null,
        watch: run.plan.watches.map(w => w.spec),
    };
    fs.writeFileSync(path.join(root, 'run.json'), `${JSON.stringify(record, null, 1)}\n`);
}
