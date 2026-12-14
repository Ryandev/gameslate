import { bizhawkHostFlag } from '../common/pc-host.js';
import { runPresses } from './attract.js';
import { readBk2 } from './bk2.js';
import {
    PRESS_FRAMES,
    parseStepsFile,
    parseStepsFlag,
    stepsToPresses,
    type Press,
    type Quiet,
} from './boot-steps.js';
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

/*
 * `--host pc` plays PlayStation movies only. The N64's BizHawk runs on the PC under Proton, where
 * GLideN64 draws the 3D scene black (docs/emulator-driving.md, 2026-12-14): its screen.png and
 * the frame buffer in its RDRAM would be wrong.
 */
export function refuseN64OnPc(flags: ReadonlyMap<string, string>): void {
    if (bizhawkHostFlag(flags.get('host')) === 'pc')
        throw new Error(
            "--host pc replays PlayStation movies only: the N64's BizHawk runs there under Proton, where GLideN64 draws the 3D scene black, so its screens would be wrong. Replay N64 movies on Windows (no --host)",
        );
}

/* RetroArch's replay feeds the movie's pads through its own input, with no copy to write presses into */
export function refusePressesOff(emulator: string, flags: ReadonlyMap<string, string>): void {
    if (
        ['press', ...RECIPE_FLAGS, 'steps-at', 'quiet'].some(f => flags.has(f)) &&
        emulator !== 'bizhawk'
    )
        throw new Error(
            '--press, --steps, --steps-file, --steps-at and --quiet on a TAS need --emulator bizhawk',
        );
}

/** The presses and quiet windows a TAS run makes on top of its movie (press.ts). */
export interface TasInput {
    presses: Press[];
    quiets: Quiet[];
}

/* `--quiet 9026-9200,…`: input lines (both ends included) played with the pad at rest */
function parseQuiets(flag: string | undefined, length: number): Quiet[] {
    if (flag === undefined) return [];
    return flag.split(',').map(spec => {
        const m = /^([1-9]\d*)-(\d+)$/.exec(spec);
        const frame = Number(m?.[1]);
        const through = Number(m?.[2]);
        if (!m || through < frame)
            throw new Error(
                `--quiet ${spec} isn't <from>-<to> (frames from 1, from no later than to)`,
            );
        if (through >= length)
            throw new Error(`--quiet ${spec} runs past the movie's ${length} frames`);
        return { frame, through };
    });
}

/** A recipe's whole span from `at`, its trailing waits included: quiet, so the movie can't steer it. */
export function recipeQuiet(
    flags: ReadonlyMap<string, string>,
    at: number,
    read: (file: string) => Buffer,
): Quiet {
    const text = flags.get('steps');
    const file = flags.get('steps-file');
    if (text === undefined && file === undefined)
        throw new Error('--steps-at needs --steps or --steps-file');
    const steps =
        file === undefined
            ? parseStepsFlag(text ?? '')
            : parseStepsFile(read(file).toString('utf8'), file);
    return { frame: at, through: at + stepsToPresses(steps, PRESS_FRAMES).endFrame - 1 };
}

/**
 * The presses `--press <frame>:<button>[:<frames held>],…`, or a recipe (`--steps`,
 * `--steps-file`) started at `--steps-at <frame>`, ask of a movie of `length` frames, with the
 * windows `--quiet` blanks and the recipe's own span; each needs its after-snapshots inside the movie.
 */
export function tasInput(
    flags: ReadonlyMap<string, string>,
    length: number,
    read: (file: string) => Buffer,
): TasInput {
    const at = flags.get('steps-at');
    const recipe = RECIPE_FLAGS.some(f => flags.has(f));
    if (recipe && at === undefined)
        throw new Error(
            "a recipe on a TAS needs --steps-at <frame>: it presses on top of the movie's input from there",
        );
    if (at !== undefined && !recipe) throw new Error('--steps-at needs --steps or --steps-file');
    if (at !== undefined && !/^[1-9]\d*$/.test(at))
        throw new Error(`--steps-at ${at} isn't a frame number (from 1)`);
    const presses = runPresses(flags, length, read, Number(at ?? 0)).sort(
        (a, b) => a.frame - b.frame,
    );
    const quiets = [
        ...parseQuiets(flags.get('quiet'), length),
        ...(at === undefined ? [] : [recipeQuiet(flags, Number(at), read)]),
    ].sort((a, b) => a.frame - b.frame);
    const last = Math.max(...POKE_AFTER_FRAMES);
    for (const p of [...presses, ...quiets])
        if (p.frame + last > length)
            throw new Error(
                `the ${'button' in p ? `press of ${p.button}` : 'quiet window'} at frame ${p.frame} needs its snapshot ${last} frames on, past the movie's ${length} frames`,
            );
    return { presses, quiets };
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
    quiets: readonly Quiet[];
    /** the snapshot folder of a movie, by its SHA1 */
    rootFor: (movieSha1: string) => string;
    targets: readonly number[];
    resumeFrom: number | undefined;
    read: (file: string) => string;
}): PokedRun & { played: Buffer | undefined; pokes: Poke[] } {
    const { flags, presses, quiets } = run;
    refuseN64OnPc(flags);
    const movie = run.unpressed ?? run.movieFile;
    /* the movie is read for its length only when there are pokes to check against it */
    const poking = flags.has('poke') || flags.has('poke-file');
    const pokes = poking ? pokesFrom(flags, readBk2(run.movieFile).frames.length, run.read) : [];
    const plan = planPokedRun({
        root: run.rootFor(sha1(movie)),
        pokes,
        presses,
        quiets,
        targets: run.targets,
        resumeFrom: run.resumeFrom,
    });
    const altered = pokes.length > 0 || presses.length > 0 || quiets.length > 0;
    if (altered) writePokes(plan.snapshotDir, pokes, presses, quiets);
    const pressing = presses.length > 0 || quiets.length > 0;
    const played = pressing ? pressedMovie(movie, presses, quiets) : run.unpressed;
    return { ...plan, played, pokes };
}
