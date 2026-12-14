import { refuseN64OnPc } from './altered-run.js';
import { readBk2 } from './bk2.js';
import { moviePak, type MoviePak } from './bk2-settings.js';
import { type N64Core, n64CoreOf, parseCoreOptions } from './n64-cores.js';
import { portOf } from '../common/retroarch-command.js';
import {
    type TasRunOptions,
    allowsOppositeC,
    coreOptionsFor,
    runTasTo,
    sha1,
    snapshotRoot,
} from './tas-run.js';

/* `drive tas --retroarch` and `drive attract --retroarch`: a movie replayed in RetroArch (tas-run.ts) */

/** the RetroArch replay drives player 1 only and can't cycle the power: dropping either desyncs */
function refuseForRetroArch(movie: { otherPlayerFrames: number; powerFrames: number }): void {
    if (movie.otherPlayerFrames > 0) {
        throw new Error(
            `the movie uses other controllers on ${movie.otherPlayerFrames} frames; the RetroArch replay drives only player 1: use --emulator bizhawk`,
        );
    }
    if (movie.powerFrames > 0)
        throw new Error(
            `the movie cycles the power on ${movie.powerFrames} frames; the RetroArch replay can't: use --emulator bizhawk`,
        );
}

/**
 * The core options with player 1's pak (`<core>-pak1`) set to the movie's, refused when
 * `--options` sets another. Both cores name the paks as the movie's are named: none, memory,
 * rumble. A movie that records no pak (`moviePak` undefined) leaves the options as they are.
 */
export function retroArchPakOptions(
    core: N64Core,
    pak: MoviePak | undefined,
    overrides: Readonly<Record<string, string>>,
): Record<string, string> {
    if (pak === undefined) return { ...overrides };
    const key = Object.keys(core.options).find(k => k.endsWith('-pak1'));
    if (key === undefined) throw new Error(`${core.name} has no player 1 pak option`);
    const given = overrides[key];
    if (given !== undefined && given !== pak)
        throw new Error(`the movie's pak is ${pak}, but --options sets ${key} = "${given}"`);
    return { ...overrides, [key]: pak };
}

/** A RetroArch replay as `runTasTo` takes it, and the frames to stop at, in order. */
export interface RetroArchPlan {
    opts: TasRunOptions;
    targets: number[];
}

/**
 * The replay of `movieFile` in RetroArch that `--retroarch`, `--core`, `--options` and `--port`
 * ask for. Its snapshots are keyed by the movie's bytes, the core and its options
 * (`snapshotRoot`), so `drive tas` and `drive attract` share them for one movie.
 */
export function retroArchPlan(run: {
    retroarch: string;
    core: string;
    movieFile: Buffer;
    rom: string;
    romSha1: string;
    targets: readonly number[];
    flags: ReadonlyMap<string, string>;
    /** reads `--options` */
    read: (file: string) => string;
    log: (line: string) => void;
}): RetroArchPlan {
    refuseN64OnPc(run.flags);
    const movie = readBk2(run.movieFile);
    refuseForRetroArch(movie);
    const optionsFile = run.flags.get('options');
    const overrides = optionsFile ? parseCoreOptions(run.read(optionsFile)) : {};
    const core = n64CoreOf(run.core);
    const coreOptions = coreOptionsFor(
        core,
        retroArchPakOptions(core, moviePak(run.movieFile), overrides),
    );
    return {
        opts: {
            retroarch: run.retroarch,
            core: run.core,
            coreOptions,
            rom: run.rom,
            frames: movie.frames,
            snapshotDir: snapshotRoot(run.romSha1, sha1(run.movieFile), run.core, coreOptions),
            port: portOf(run.flags),
            log: run.log,
            allowOppositeC: allowsOppositeC(run.flags),
        },
        targets: [...run.targets].sort((a, b) => a - b),
    };
}

/** Plays the plan to each target, printing each snapshot's folder; it starts from the nearest snapshot an earlier run left. */
export async function tasInRetroArch(plan: RetroArchPlan): Promise<number> {
    for (const frame of plan.targets)
        process.stdout.write(`${frame}\t${await runTasTo(plan.opts, frame)}\n`);
    return 0;
}
