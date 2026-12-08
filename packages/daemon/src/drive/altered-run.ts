import { runPresses } from './attract.js';
import { readBk2 } from './bk2.js';
import type { Press } from './boot-steps.js';
import {
    POKE_AFTER_FRAMES,
    type Poke,
    type PokedRun,
    planPokedRun,
    pokesFrom,
    writePokes,
} from './poke.js';
import { pressedMovie } from './press.js';
import { sha1 } from './tas-run.js';

/* what `drive tas --emulator bizhawk` plays and where it files, with its pokes and presses */

const RECIPE_FLAGS = ['steps', 'steps-file'] as const;

/* RetroArch's replay feeds the movie's pads through its own input, with no copy to write presses into */
export function refusePressesOff(emulator: string, flags: ReadonlyMap<string, string>): void {
    if (['press', ...RECIPE_FLAGS, 'steps-at'].some(f => flags.has(f)) && emulator !== 'bizhawk')
        throw new Error(
            '--press, --steps, --steps-file and --steps-at on a TAS need --emulator bizhawk',
        );
}

/**
 * The presses `--press <frame>:<button>[:<frames held>],…`, or a recipe (`--steps`,
 * `--steps-file`) started at `--steps-at <frame>`, ask of a movie of `length` frames; each needs
 * its after-snapshots inside the movie.
 */
export function tasPresses(
    flags: ReadonlyMap<string, string>,
    length: number,
    read: (file: string) => Buffer,
): Press[] {
    const at = flags.get('steps-at');
    const recipe = RECIPE_FLAGS.some(f => flags.has(f));
    if (recipe && at === undefined)
        throw new Error(
            "a recipe on a TAS needs --steps-at <frame>: it presses on top of the movie's input from there",
        );
    if (at !== undefined && !recipe) throw new Error('--steps-at needs --steps or --steps-file');
    if (at !== undefined && !/^\d+$/.test(at))
        throw new Error(`--steps-at ${at} isn't a frame number`);
    const presses = runPresses(flags, length, read, Number(at ?? 0)).sort(
        (a, b) => a.frame - b.frame,
    );
    const last = Math.max(...POKE_AFTER_FRAMES);
    for (const p of presses)
        if (p.frame + last > length)
            throw new Error(
                `the press of ${p.button} at frame ${p.frame} needs its snapshot ${last} frames on, past the movie's ${length} frames`,
            );
    return presses;
}

/**
 * A BizHawk TAS run's plan: the movie it plays (`played`: a copy, or undefined for the movie
 * itself), its pokes, and where it files. Presses go into the played copy (press.ts) but not
 * into the folder's movie part, which is the unpressed movie's; pokes.json is filed first.
 */
export function planAlteredTas(run: {
    movieFile: Buffer;
    /** the copy `--video` or `--cpu` asks for */
    unpressed: Buffer | undefined;
    flags: ReadonlyMap<string, string>;
    presses: readonly Press[];
    /** the snapshot folder of a movie, by its SHA1 */
    rootFor: (movieSha1: string) => string;
    targets: readonly number[];
    resumeFrom: number | undefined;
    read: (file: string) => string;
}): PokedRun & { played: Buffer | undefined; pokes: Poke[] } {
    const { flags, presses } = run;
    const movie = run.unpressed ?? run.movieFile;
    /* the movie is read for its length only when there are pokes to check against it */
    const poking = flags.has('poke') || flags.has('poke-file');
    const pokes = poking ? pokesFrom(flags, readBk2(run.movieFile).frames.length, run.read) : [];
    const plan = planPokedRun({
        root: run.rootFor(sha1(movie)),
        pokes,
        presses,
        targets: run.targets,
        resumeFrom: run.resumeFrom,
    });
    if (pokes.length > 0 || presses.length > 0) writePokes(plan.snapshotDir, pokes, presses);
    const played = presses.length > 0 ? pressedMovie(movie, presses) : run.unpressed;
    return { ...plan, played, pokes };
}
