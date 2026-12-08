import fs from 'node:fs';
import type { MovieFrame } from './bk2.js';
import { n64CoreOf, parseCoreOptions } from './n64-cores.js';
import { coreOptionsFor, runTasTo, sha1, snapshotRoot } from './tas-run.js';

/* `drive tas --retroarch` and `drive attract --retroarch`: a movie replayed in RetroArch (tas-run.ts) */

/** the RetroArch replay drives player 1 only and can't cycle the power: dropping either desyncs */
export function refuseForRetroArch(movie: {
    otherPlayerFrames: number;
    powerFrames: number;
}): void {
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

/** `--options <core-options.cfg>`: core options over the core's own, none unless given. */
export function readCoreOverrides(flags: ReadonlyMap<string, string>): Record<string, string> {
    const optionsFile = flags.get('options');
    return optionsFile ? parseCoreOptions(fs.readFileSync(optionsFile, 'utf8')) : {};
}

/**
 * A movie replayed in RetroArch to each target frame, printing each snapshot's folder. The
 * snapshots are keyed by the movie's bytes, the core and its options (`snapshotRoot`), so a run
 * starts from the nearest one an earlier run left.
 */
export async function tasInRetroArch(run: {
    retroarch: string;
    core: string;
    movieFile: Buffer;
    frames: readonly MovieFrame[];
    rom: string;
    romSha1: string;
    targets: readonly number[];
    overrides: Readonly<Record<string, string>>;
    port: number;
    log: (line: string) => void;
}): Promise<number> {
    const coreOptions = coreOptionsFor(n64CoreOf(run.core), run.overrides);
    const opts = {
        retroarch: run.retroarch,
        core: run.core,
        coreOptions,
        rom: run.rom,
        frames: run.frames,
        snapshotDir: snapshotRoot(run.romSha1, sha1(run.movieFile), run.core, coreOptions),
        port: run.port,
        log: run.log,
    };
    for (const frame of [...run.targets].sort((a, b) => a - b)) {
        process.stdout.write(`${frame}\t${await runTasTo(opts, frame)}\n`);
    }
    return 0;
}
