import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { z } from 'zod';
import { isPluginByGame, liveFileFor } from '../plugin-package/live-file.js';
import type { PluginManifest } from '../plugin-package/manifest.js';
import { PluginSandbox } from './live-sandbox.js';
import { logLine } from './log-line.js';
import { OPEN_GAME_MEMORY_BYTES } from './open-game.js';
import { pinnedFile, textOf } from './pinned-file.js';
import { engineStopped, watched } from './load-watch.js';
import { errorText, PluginFault } from './quickjs-guest-core.js';
import { SANDBOX_LIMITS } from './sandbox-limits.js';
import { repeatedConditions } from './repeated-conditions.js';

/*
 * What loading a plugin's live code costs, counted and not timed (docs/specs/plugin-template.md,
 * TEMPLATE-34): the app stops a load past its time and refuses the plugin, with every game in it, and
 * how long a load takes says as much of the machine as of the code. The sandbox's engine reads the
 * budget's clock after a fixed amount of its own work, so the reads, "steps", count that work the
 * same on every machine.
 *
 * What a step doesn't see: one long call of the engine's own (300 searches of a text of 4 million
 * letters take 3.8 s and 4 steps).
 */

/**
 * The most a file that the app loads may take. Of the 14 plugins released on 2027-01-01, PlayStation
 * with 21 games took the most: 185 steps and 3.3 million letters. A Super Nintendo build that was
 * stopped on a busy laptop took 729 steps, and 3.2 million letters. Near 8.5 million the description no
 * longer fits the sandbox's memory. The whole table is on #1249.
 */
export const LOAD_LIMITS = { steps: 250, letters: 4_000_000 } as const;

/* past this the load is stopped, so code that never ends doesn't hang the check */
const GIVE_UP_STEPS = 10 * LOAD_LIMITS.steps;

/* letters written again above this share of a game's are worth naming as the cause */
const REPEATED_SHARE = 0.1;

interface GameSize {
    id: string;
    letters: number;
    catalogue: unknown;
}

/** What one file of live code took to load. */
export interface LoadCost {
    /** the game whose own file this is, in a plugin by game */
    game?: string;
    /** how often the engine read the clock, from the file's first line to the end of `describe` */
    steps: number;
    /** the length of what `describe` said */
    letters: number;
    /** each game the file describes, the largest first; none when the load was cut short */
    games: GameSize[];
    /** why the load didn't end, when what it took until then is too much by itself */
    cutShort?: 'steps' | 'memory' | 'error';
}

/** What loading each file took, and the files of a plugin by game that can't be run. */
export interface LoadCosts {
    costs: LoadCost[];
    /** each led by the game's id */
    unrunnable: string[];
}

/* the core's own schema holds the description to its contract; this reads only what is counted */
const DescribedGames = z.object({
    packs: z.array(z.object({ id: z.string(), catalogue: z.unknown() }).passthrough()),
});

/* why a load that failed is a matter of its cost, or undefined when it isn't */
function cutShortBy(error: unknown, steps: number): LoadCost['cutShort'] {
    if (steps > GIVE_UP_STEPS) return 'steps';
    if (error instanceof PluginFault && error.kind === 'over-memory') return 'memory';
    return steps > LOAD_LIMITS.steps ? 'error' : undefined;
}

interface Measured {
    cost?: LoadCost;
    /** what the file failed with */
    error?: unknown;
}

function measure(
    open: (now: () => number) => PluginSandbox,
    watch: (run: () => string) => string,
): Measured {
    let steps = 0;
    /* stands still, so a busy machine changes nothing, until there is no doubt */
    const now = () => {
        steps += 1;
        return steps > GIVE_UP_STEPS ? Number.MAX_SAFE_INTEGER : 0;
    };
    let sandbox: PluginSandbox | undefined;
    try {
        const text = watch(() => {
            sandbox = open(now);
            return sandbox.describeText();
        });
        const loadSteps = steps;
        const games = DescribedGames.parse(JSON.parse(text)).packs.map(pack => ({
            id: pack.id,
            letters: JSON.stringify(pack).length,
            catalogue: pack.catalogue,
        }));
        games.sort((one, other) => other.letters - one.letters);
        return { cost: { steps: loadSteps, letters: text.length, games } };
    } catch (error) {
        /* Recovered: a load cut short is an answer, and the caller says what else went wrong. */
        const cutShort = cutShortBy(error, steps);
        return cutShort ? { error, cost: { steps, letters: 0, games: [], cutShort } } : { error };
    } finally {
        sandbox?.dispose();
    }
}

/**
 * What each file of live code the app loads costs: one for the plugin, or one for each game of a
 * plugin by game, opened as `openGame` opens it. A file whose bytes can't be read is left out, and so
 * is a plugin's one file that fails: the core's checks name both. They run no game's own file, so one
 * that fails is named here. Code that only the watch ends leaves `quickJs` stopped: nothing may run in it.
 */
export function loadCosts(
    quickJs: QuickJSWASMModule,
    dir: string,
    manifest: PluginManifest,
): LoadCosts {
    const result: LoadCosts = { costs: [], unrunnable: [] };
    const { loadWallMs } = SANDBOX_LIMITS;
    const byGame = isPluginByGame(manifest);
    /* a plugin's one file is the same for every game */
    for (const { id } of byGame ? manifest.games : manifest.games.slice(0, 1)) {
        const bytes = pinnedFile(dir, liveFileFor(manifest, id));
        if (typeof bytes === 'string') continue;
        const settings = byGame ? { game: id, memoryBytes: OPEN_GAME_MEMORY_BYTES } : {};
        const open = (now: () => number) =>
            new PluginSandbox(quickJs, textOf(bytes), manifest.id, {
                log: () => {},
                now,
                ...settings,
            });
        /* watched, since counted steps end no code that the engine can't interrupt */
        const { cost, error } = measure(
            now => open(now),
            run =>
                watched(
                    quickJs,
                    { wallMs: loadWallMs, workMs: loadWallMs },
                    run,
                    () => new PluginFault(`${manifest.id}: loading: interrupted`, 'over-time'),
                ),
        );
        if (cost) result.costs.push(byGame ? { ...cost, game: id } : cost);
        const isNamedByCost = cost !== undefined && cost.cutShort !== 'error';
        if (engineStopped(quickJs)) {
            if (!isNamedByCost)
                result.unrunnable.push(
                    `refused: ${byGame ? id : manifest.id}: loading: interrupted. Its code was still in one step of the engine's after ${loadWallMs / 1000} s: look for a regular expression that tries every way to match a text, or a search of a very long one.`,
                );
            /* nothing runs in that engine any more */
            return result;
        }
        if (byGame && error !== undefined && !isNamedByCost)
            result.unrunnable.push(`${id}: its file can't be run: ${logLine(errorText(error))}`);
    }
    return result;
}

const inWords = (count: number): string => count.toLocaleString('en-GB');

const CUT_SHORT = {
    steps: 'stopped there, as code that may never end',
    memory: 'out of memory there',
    error: 'failed there',
} as const;

/** The line `validate` prints of a load, over the limit or not. */
export function loadCostLine({ game, steps, letters, games, cutShort }: LoadCost): string {
    const load = `load${game === undefined ? '' : ` of ${game}`}: ${inWords(steps)} of ${inWords(LOAD_LIMITS.steps)} steps`;
    if (cutShort) return `${load}, ${CUT_SHORT[cutShort]}`;
    const [largest] = games;
    const most =
        largest && game === undefined
            ? `; most letters: ${largest.id}, ${inWords(largest.letters)}`
            : '';
    return `${load}, ${inWords(letters)} of ${inWords(LOAD_LIMITS.letters)} letters${most}`;
}

/* what to do about the game that costs most */
function adviceOn({ id, letters, catalogue }: GameSize, isOverSteps: boolean): string {
    const repeated = repeatedConditions(catalogue);
    const { worst } = repeated;
    if (worst !== undefined && repeated.letters >= letters * REPEATED_SHARE)
        return (
            `${inWords(repeated.letters)} of its letters are conditions written again. The worst, ${inWords(worst.letters)} letters long, stands ${worst.times} times, ` +
            `first at ${worst.at}. Write a condition that many rows use once, by name, in the catalogue's \`conditions\`, and put { ref: '<its name>' } in each row.`
        );
    const few = 'Few of its letters are conditions written again, so';
    return isOverSteps
        ? `${few} look for a search or a table that ${id} makes anew for each row, and make it once.`
        : `${few} there is too much data in one file: look at what ${id} lists most of, and leave out what no page shows.`;
}

const LOAD_TIME = `${SANDBOX_LIMITS.loadMs / 1000} s`;

/* what the app does with a load past its limits */
const whyItMatters = (game: string | undefined): string =>
    game === undefined
        ? `The app stops a plugin that takes ${LOAD_TIME} to load or runs out of memory, and every game in it goes with it: on a slow PC this one comes near that.`
        : `The app doesn't open a game whose file takes ${LOAD_TIME} or runs out of memory: on a slow PC ${game} comes near that. The plugin's other games aren't touched.`;

const ADVICE_CUT_SHORT = {
    steps: "Look for a loop that doesn't end, or a search made again for each row.",
    memory: 'Look for a table or a text that grows with each row, or too much data in one file.',
    error: 'Mend what it fails with first, then look for a search made again for each row.',
} as const;

/** Why a load is too near the app's limit, which game costs most and what to do; undefined when it isn't. */
export function loadCostProblem(cost: LoadCost): string | undefined {
    const { game, steps, letters, games, cutShort } = cost;
    const said = `${loadCostLine(cost)}. ${whyItMatters(game)}`;
    if (cutShort) return `${said} ${ADVICE_CUT_SHORT[cutShort]}`;
    const isOverSteps = steps > LOAD_LIMITS.steps;
    if (!isOverSteps && letters <= LOAD_LIMITS.letters) return undefined;
    const [largest] = games;
    /* a description with no pack in it, which the core's checks refuse by themselves */
    if (largest === undefined) return said;
    const likeliest =
        game === undefined
            ? `The game with the most letters is most likely the one that costs most: ${largest.id}. `
            : '';
    return `${said} ${likeliest}${adviceOn(largest, isOverSteps)}`;
}
