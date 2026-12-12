import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { psxPlatform } from '@gameslate/sources/consoles/psx';
import {
    bizhawkVersionFlag,
    bizhawkVersionFor,
    compareVersions,
    movieOrigin,
} from '../common/bizhawk.js';
import {
    type BizhawkConsole,
    type BizhawkHost,
    runBizhawkMovie,
    windowsBizhawkHost,
} from '../common/bizhawk-run.js';
import { collectBizhawkMovie } from '../common/bizhawk-collect.js';
import {
    type Poke,
    planPokedRun,
    pokesFromIn,
    POKE_AFTER_FRAMES,
    writePokes,
} from '../common/poke.js';
import {
    PRESS_FRAMES,
    type Press,
    type Quiet,
    padStepsToPresses,
    parseStepsFile,
    parseStepsFlag,
    pressHold,
} from '../common/steps.js';
import { parsePsxWatches, type PsxWatch } from './psx-attract.js';
import {
    type PsxBios,
    type PsxBiosRegion,
    biosConfig,
    installPsxBios,
    psxBiosFromEnv,
} from './psx-bios.js';
import { PSX_LUA_RAM, psxBizhawkConsole, withoutPath } from './psx-bizhawk.js';
import {
    PSX_BUTTONS,
    type PsxButton,
    type PsxMovie,
    isPsxButton,
    pressedPsxMovie,
    readPsxBk2,
} from './psx-bk2.js';
import { psxDiscHash } from './psx-disc-hash.js';
import { sha1OfFile } from './psx-retroarch.js';

/*
 * `drive tas <movie.bk2> <disc.cue> <frames> --emulator bizhawk` for a PlayStation movie: the
 * movie replayed in BizHawk on the player's own BIOS (`PSX_BIOS`), to snapshots in the layout
 * of a PS1 attract run, so `drive find` and `drive codes` read them alike. Before BizHawk
 * starts it checks the disc is the movie's (BizHawk's disc hash), the BIOS is a known dump of
 * the region the movie booted, and the movie's own BIOS is the one booted, or that
 * `--other-bios allow` says to play it on another (a deviation, which must then prove sync).
 */

const FLAGS: ReadonlySet<string> = new Set([
    'emulator',
    'bizhawk',
    'watch',
    'resume',
    'collect',
    'poke',
    'poke-file',
    'press',
    'steps',
    'steps-file',
    'steps-at',
    'quiet',
    'other-bios',
]);
/* Nymashock arrived in BizHawk 2.8 (its tree); Octoshock is in every 2.x */
const NYMASHOCK_SINCE = '2.8';
/* a whole PS1 RPG movie is ~300k frames; BizHawk replays it unthrottled in well under this */
const BIZHAWK_TIMEOUT_MS = 3 * 60 * 60 * 1000;

/** The region a serial's disc boots: what BizHawk asks its firmware for (`PSX+U`). */
export function serialRegion(buildId: string): PsxBiosRegion {
    const prefix = buildId.slice(0, 4).toUpperCase();
    if (['SLUS', 'SCUS', 'PAPX'].includes(prefix)) return 'U';
    if (['SLES', 'SCES', 'SCED'].includes(prefix)) return 'E';
    if (['SLPS', 'SCPS', 'SLPM', 'SIPS', 'SCPM'].includes(prefix)) return 'J';
    throw new Error(`${buildId}: no region known for a ${prefix} serial`);
}

/** What the BIOS check concludes: the BIOS to boot is the movie's, or another one allowed. */
export function checkPsxBios(
    movie: Pick<PsxMovie, 'bios'>,
    bios: PsxBios,
    region: PsxBiosRegion,
    otherBios: string | undefined,
): 'movie' | 'other' {
    if (otherBios !== undefined && otherBios !== 'allow')
        throw new Error(`--other-bios takes "allow", not "${otherBios}"`);
    if (bios.region !== region)
        throw new Error(
            `the disc boots a ${region} BIOS; PSX_BIOS is ${bios.name} (${bios.region})`,
        );
    if (movie.bios && movie.bios.region !== region)
        throw new Error(`the movie booted a ${movie.bios.region} BIOS, the disc is ${region}`);
    if (movie.bios?.sha1 === bios.sha1) return 'movie';
    if (otherBios === 'allow') return 'other';
    throw new Error(
        movie.bios
            ? `the movie was made on the BIOS with sha1 ${movie.bios.sha1}; PSX_BIOS is ${bios.name} (${bios.sha1}). ` +
                  'A BIOS boots in its own time, so the movie may desync: --other-bios allow plays it anyway (then prove it holds sync)'
            : `the movie's header names no BIOS; --other-bios allow plays it on ${bios.name} (then prove it holds sync)`,
    );
}

/** `--press <frame>:<button>[:<frames held>],…` on the PS1 pad, inside a movie of `length` frames. */
export function parsePsxPresses(flag: string | undefined, length: number): Press<PsxButton>[] {
    if (flag === undefined) return [];
    return flag.split(',').map(spec => {
        const m = /^([1-9]\d*):([^:]+)(?::([1-9]\d*))?$/.exec(spec);
        const button = m?.[2] ?? '';
        if (!m || !isPsxButton(button))
            throw new Error(
                `--press ${spec} isn't <frame>:<button>[:<frames held>] (${PSX_BUTTONS.join(', ')})`,
            );
        const press: Press<PsxButton> = {
            frame: Number(m[1]),
            button,
            ...(m[3] === undefined ? {} : { hold: Number(m[3]) }),
        };
        if (press.frame + pressHold(press) > length)
            throw new Error(`--press ${spec} runs past the movie's ${length} frames`);
        return press;
    });
}

/* `--quiet 9026-9200,…`: input lines (both ends included) played with the pad's buttons up */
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

/** The presses and quiet windows a PS1 run makes on top of its movie: `--press`, or a recipe at `--steps-at`, and `--quiet`. */
export function psxTasInput(
    flags: ReadonlyMap<string, string>,
    length: number,
    read: (file: string) => string,
): { presses: Press<PsxButton>[]; quiets: Quiet[] } {
    const text = flags.get('steps');
    const file = flags.get('steps-file');
    const at = flags.get('steps-at');
    const recipe = text !== undefined || file !== undefined;
    if (text !== undefined && file !== undefined)
        throw new Error('--steps or --steps-file, not both');
    if (recipe && flags.has('press'))
        throw new Error('--press or a recipe (--steps, --steps-file), not both');
    if (recipe !== (at !== undefined))
        throw new Error(
            'a recipe on a TAS needs --steps-at <frame>, and --steps-at needs a recipe',
        );
    const quiets = parseQuiets(flags.get('quiet'), length);
    let presses = parsePsxPresses(flags.get('press'), length);
    if (recipe && at !== undefined) {
        if (!/^[1-9]\d*$/.test(at))
            throw new Error(`--steps-at ${at} isn't a frame number (from 1)`);
        const steps =
            file === undefined ? parseStepsFlag(text ?? '') : parseStepsFile(read(file), file);
        const made = padStepsToPresses(steps, PRESS_FRAMES, {
            names: PSX_BUTTONS,
            is: isPsxButton,
        });
        const from = Number(at);
        presses = made.presses.map(p => ({ ...p, frame: p.frame + from }));
        /* the recipe's whole span, its trailing waits included: quiet, so the movie can't steer it */
        quiets.push({ frame: from, through: from + made.endFrame - 1 });
    }
    const last = Math.max(...POKE_AFTER_FRAMES);
    for (const p of [...presses, ...quiets])
        if (p.frame + last > length)
            throw new Error(
                `the alteration at frame ${p.frame} needs its snapshot ${last} frames on, past the movie's ${length} frames`,
            );
    return {
        presses: presses.sort((a, b) => a.frame - b.frame),
        quiets: quiets.sort((a, b) => a.frame - b.frame),
    };
}

/**
 * Where a PS1 movie's snapshots go: never in a repo. By the disc's build id, then the movie, the
 * BizHawk and the BIOS (a run on another BIOS isn't the same series).
 */
export function psxTasSnapshotRoot(
    buildId: string,
    movieSha1: string,
    bizhawkVersion: string,
    biosSha1: string,
): string {
    const name = `${movieSha1.slice(0, 12)}-bizhawk-${bizhawkVersion}-bios-${biosSha1.slice(0, 8)}`;
    return path.join(os.homedir(), '.cache', 'gameslate', 'snapshots', buildId, name);
}

const sha1 = (data: Buffer) => crypto.createHash('sha1').update(data).digest('hex');

/** The positive frame a flag names, or undefined. */
function frameFlag(flag: string | undefined, name: string): number | undefined {
    if (flag === undefined) return undefined;
    if (!/^[1-9]\d*$/.test(flag)) throw new Error(`--${name} ${flag} isn't a frame`);
    return Number(flag);
}

/** What one PS1 replay is: checked in full before BizHawk starts. */
export interface PsxTasPlan {
    movie: PsxMovie;
    buildId: string;
    bizhawkVersion: string;
    bios: PsxBios;
    region: PsxBiosRegion;
    biosIs: 'movie' | 'other';
    watches: PsxWatch[];
    pokes: Poke[];
    presses: Press<PsxButton>[];
    quiets: Quiet[];
    targets: number[];
    resumeFrom: number | undefined;
    snapshotDir: string;
    resumeDir: string;
    /** the movie BizHawk plays: a copy with the presses, or undefined for the movie itself */
    played: Buffer | undefined;
}

/** Reads and checks everything a PS1 replay needs: the movie, the disc, the BIOS, the alterations. */
export function planPsxTas(run: {
    movieFile: Buffer;
    disc: string;
    frameList: string;
    flags: ReadonlyMap<string, string>;
    bios: PsxBios;
    discHash: (cue: string) => string;
    buildIdOf: (disc: string) => string;
    read: (file: string) => string;
}): PsxTasPlan {
    const { flags } = run;
    const unknown = [...flags.keys()].find(f => !FLAGS.has(f));
    if (unknown) throw new Error(`--${unknown} doesn't apply to a PlayStation movie`);
    if (flags.get('emulator') !== 'bizhawk')
        throw new Error('a PlayStation movie replays in BizHawk only: give --emulator bizhawk');
    if (!/\.cue$/i.test(run.disc))
        throw new Error("a PlayStation movie's disc is given as its .cue (BizHawk hashes its TOC)");
    const movie = readPsxBk2(run.movieFile);
    const discHash = run.discHash(run.disc);
    if (discHash !== movie.discHash)
        throw new Error(
            `the movie was made on the disc BizHawk hashes ${movie.discHash}; this disc is ${discHash}`,
        );
    const buildId = run.buildIdOf(run.disc);
    const region = serialRegion(buildId);
    const biosIs = checkPsxBios(movie, run.bios, region, flags.get('other-bios'));
    const origin = movieOrigin(movie.header);
    const bizhawkVersion =
        bizhawkVersionFlag(flags.get('bizhawk')) ?? bizhawkVersionFor(origin.version);
    if (movie.core === 'Nymashock' && compareVersions(bizhawkVersion, NYMASHOCK_SINCE) < 0)
        throw new Error(
            `a Nymashock movie needs BizHawk ${NYMASHOCK_SINCE} or later, not ${bizhawkVersion}`,
        );
    const targets = run.frameList === '-' ? [] : run.frameList.split(',').map(Number);
    if (targets.some(f => !Number.isInteger(f) || f <= 0))
        throw new Error(`"${run.frameList}" isn't a list of frames`);
    const watches = parsePsxWatches(flags.get('watch'));
    const pokes = pokesFromIn(PSX_LUA_RAM, flags, movie.frames, run.read);
    const { presses, quiets } = psxTasInput(flags, movie.frames, run.read);
    const resumeFrom = frameFlag(flags.get('resume'), 'resume');
    const plan = planPokedRun({
        root: psxTasSnapshotRoot(buildId, sha1(run.movieFile), bizhawkVersion, run.bios.sha1),
        pokes,
        presses,
        quiets,
        targets,
        resumeFrom,
    });
    if (plan.targets.length === 0 && watches.length === 0)
        throw new Error('this run would snapshot nothing: give frames or --watch');
    const pressing = presses.length > 0 || quiets.length > 0;
    return {
        movie,
        buildId,
        bizhawkVersion,
        bios: run.bios,
        region,
        biosIs,
        watches,
        pokes,
        presses,
        quiets,
        targets: plan.targets,
        resumeFrom,
        snapshotDir: plan.snapshotDir,
        resumeDir: plan.resumeDir,
        played: pressing ? pressedPsxMovie(run.movieFile, presses, quiets) : undefined,
    };
}

/** What the series records beside its snapshots: the disc, the BIOS, the movie, the BizHawk. */
export function writePsxTasRecord(
    plan: PsxTasPlan,
    disc: { dataTrackSha1: string; movieSha1: string },
): void {
    fs.mkdirSync(plan.snapshotDir, { recursive: true });
    const record = {
        buildId: plan.buildId,
        dataTrackSha1: disc.dataTrackSha1,
        discHash: plan.movie.discHash,
        emulator: `bizhawk-${plan.bizhawkVersion}`,
        core: plan.movie.core,
        movieSha1: disc.movieSha1,
        bios: { sha1: plan.bios.sha1, name: plan.bios.name, region: plan.bios.region },
        movieBios: plan.movie.bios ?? null,
        biosIsTheMovies: plan.biosIs === 'movie',
        watch: plan.watches.map(w => w.spec),
    };
    fs.writeFileSync(
        path.join(plan.snapshotDir, 'run.json'),
        `${JSON.stringify(record, null, 1)}\n`,
    );
}

/** `drive tas <movie.bk2> <disc.cue> <frames> --emulator bizhawk` for a PlayStation movie; the exit code. */
export async function runPsxTas(
    run: {
        moviePath: string;
        disc: string;
        frameList: string;
        flags: ReadonlyMap<string, string>;
        log: (line: string) => void;
    },
    host: BizhawkHost = windowsBizhawkHost,
): Promise<number> {
    const movieFile = fs.readFileSync(run.moviePath);
    const disc = path.resolve(run.disc);
    const image = withoutPath('the disc', () => psxPlatform.identify([disc]));
    if (!image) throw new Error("the disc given isn't a PlayStation disc");
    const plan = planPsxTas({
        movieFile,
        disc,
        frameList: run.frameList,
        flags: run.flags,
        bios: psxBiosFromEnv(),
        discHash: cue => withoutPath('the disc', () => psxDiscHash(cue)),
        buildIdOf: () => image.buildId,
        read: file => fs.readFileSync(file, 'utf8'),
    });
    run.log(
        `${plan.buildId}, disc ${plan.movie.discHash}, BIOS ${plan.bios.name} (${plan.biosIs === 'movie' ? "the movie's own" : `NOT the movie's ${plan.movie.bios?.sha1 ?? '(none named)'}: a deviation, prove sync`})`,
    );
    for (const p of plan.presses) run.log(`press ${p.button} at ${p.frame}, held ${pressHold(p)}`);
    for (const q of plan.quiets) run.log(`quiet ${q.frame}-${q.through}`);
    writePsxTasRecord(plan, {
        dataTrackSha1: withoutPath('the disc', () => sha1OfFile(image.path)),
        movieSha1: sha1(movieFile),
    });
    if (plan.pokes.length > 0 || plan.presses.length > 0 || plan.quiets.length > 0)
        writePokes(plan.snapshotDir, plan.pokes, plan.presses, plan.quiets);
    const console = psxBizhawkConsole({
        watches: plan.watches,
        pokes: plan.pokes,
        bios: plan.bios,
        biosConfig: dir =>
            biosConfig(plan.region, host.windowsPath(installPsxBios(dir, plan.bios))),
    });
    const snaps = await replayOrCollect(plan, {
        host,
        console,
        moviePath: run.moviePath,
        disc,
        flags: run.flags,
        log: run.log,
    });
    for (const [frame, dir] of snaps) process.stdout.write(`${frame}\t${dir}\n`);
    return 0;
}

/* the replay (from a copy of the movie when it has presses), or with `--collect` the filing of an earlier one */
async function replayOrCollect(
    plan: PsxTasPlan,
    run: {
        host: BizhawkHost;
        console: BizhawkConsole;
        moviePath: string;
        disc: string;
        flags: ReadonlyMap<string, string>;
        log: (line: string) => void;
    },
): Promise<Map<number, string>> {
    const { host, console } = run;
    const runId = frameFlag(run.flags.get('collect'), 'collect');
    if (runId !== undefined)
        return collectBizhawkMovie({
            host,
            console,
            runId: String(runId),
            snapshotDir: plan.snapshotDir,
            resumeFrom: plan.resumeFrom,
        });
    const copyDir = plan.played && fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-movie-'));
    try {
        const moviePath = copyDir ? path.join(copyDir, 'movie.bk2') : run.moviePath;
        if (copyDir && plan.played) fs.writeFileSync(moviePath, plan.played);
        return await runBizhawkMovie({
            host,
            header: plan.movie.header,
            moviePath,
            game: run.disc,
            frames: plan.targets,
            bizhawkVersion: plan.bizhawkVersion,
            snapshotDir: plan.snapshotDir,
            resumeFrom: plan.resumeFrom,
            resumeDir: plan.resumeDir,
            log: run.log,
            timeoutMs: BIZHAWK_TIMEOUT_MS,
            console,
        });
    } finally {
        if (copyDir) fs.rmSync(copyDir, { recursive: true, force: true });
    }
}
