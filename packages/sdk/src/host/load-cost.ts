import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { z } from 'zod';
import { liveFileFor } from '../plugin-package/live-file.js';
import type { PluginManifest } from '../plugin-package/manifest.js';
import { PluginSandbox } from './live-sandbox.js';
import { loadWasm } from './load-wasm.js';
import { pinnedFile, textOf } from './pinned-file.js';
import { repeatedConditions } from './repeated-conditions.js';

/*
 * What loading a plugin's live code costs, counted and not timed (docs/specs/plugin-template.md,
 * TEMPLATE-34): the app gives a load 3 s and refuses the plugin past it, with every game in it, and
 * how long a load takes says as much of the machine as of the code. The sandbox's engine reads the
 * budget's clock after a fixed amount of its own work, so the reads, "steps", count that work the
 * same on every machine.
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
    /** how often the engine read the clock, from the file's first line to the end of `describe` */
    steps: number;
    /** the length of what `describe` said */
    letters: number;
    /** each game the file describes, the largest first; none when the load was stopped */
    games: GameSize[];
}

/* the core's own schema holds the description to its contract; this reads only what is counted */
const DescribedGames = z.object({
    packs: z.array(z.object({ id: z.string(), catalogue: z.unknown() }).passthrough()),
});

function measure(open: (now: () => number) => PluginSandbox): LoadCost | undefined {
    let steps = 0;
    const isGivenUp = () => steps > GIVE_UP_STEPS;
    /* stands still, so a busy machine changes nothing, until there is no doubt */
    const now = () => {
        steps += 1;
        return isGivenUp() ? Number.MAX_SAFE_INTEGER : 0;
    };
    let sandbox: PluginSandbox | undefined;
    try {
        sandbox = open(now);
        const text = sandbox.describeText();
        const loadSteps = steps;
        const games = DescribedGames.parse(JSON.parse(text)).packs.map(pack => ({
            id: pack.id,
            letters: JSON.stringify(pack).length,
            catalogue: pack.catalogue,
        }));
        games.sort((one, other) => other.letters - one.letters);
        return { steps: loadSteps, letters: text.length, games };
    } catch {
        /* Recovered: a stopped load is the answer; any other failure is the core's own checks' to
         * name, which `validate` runs next. */
        return isGivenUp() ? { steps, letters: 0, games: [] } : undefined;
    } finally {
        sandbox?.dispose();
    }
}

/** What each file of live code the app loads costs: one for the plugin, or one for each game of a
 * plugin by game. A file that can't be read or run is left out: the core's checks name it. */
export function loadCosts(
    quickJs: QuickJSWASMModule,
    dir: string,
    manifest: PluginManifest,
): LoadCost[] {
    const wasm = loadWasm(dir, manifest);
    if (typeof wasm === 'string') return [];
    const files = new Map(
        manifest.games.map(game => {
            const live = liveFileFor(manifest, game.id);
            return [live.file, live] as const;
        }),
    );
    return [...files.values()].flatMap(file => {
        const bytes = pinnedFile(dir, file);
        if (typeof bytes === 'string') return [];
        const open = (now: () => number) =>
            new PluginSandbox(quickJs, textOf(bytes), manifest.id, { log: () => {}, wasm, now });
        return measure(open) ?? [];
    });
}

const inWords = (count: number): string => count.toLocaleString('en-GB');

/** The line `validate` prints of a load, over the limit or not. */
export function loadCostLine({ steps, letters, games: [largest] }: LoadCost): string {
    const most = largest ? `; most letters: ${largest.id}, ${inWords(largest.letters)}` : '';
    return `load: ${inWords(steps)} of ${inWords(LOAD_LIMITS.steps)} steps, ${inWords(letters)} of ${inWords(LOAD_LIMITS.letters)} letters${most}`;
}

/* what to do about the game that costs most */
function adviceOn({ id, letters, catalogue }: GameSize): string {
    const repeated = repeatedConditions(catalogue);
    const { worst } = repeated;
    if (worst === undefined || repeated.letters < letters * REPEATED_SHARE)
        return `Few of its letters are conditions written again, so look for a search or a table that ${id} makes anew for each row, and make it once.`;
    return (
        `${inWords(repeated.letters)} of its letters are conditions written again. The worst, ${inWords(worst.letters)} letters long, stands ${worst.times} times, ` +
        `first at ${worst.at}. Write a condition that many rows use once, by name, in the catalogue's \`conditions\`, and put { ref: '<its name>' } in each row.`
    );
}

/** Why a load is too near the app's limit, which game costs most and what to do; undefined when it isn't. */
export function loadCostProblem(cost: LoadCost): string | undefined {
    const { steps, letters, games } = cost;
    if (steps <= LOAD_LIMITS.steps && letters <= LOAD_LIMITS.letters) return undefined;
    const why =
        'The app stops a plugin that takes 3 s to load, and every game in it goes with it: on a busy PC this one comes near that.';
    const [largest] = games;
    if (largest === undefined)
        return `load: more than ${inWords(GIVE_UP_STEPS)} steps, so it was stopped (the most allowed is ${inWords(LOAD_LIMITS.steps)}). ${why} Look for a loop that doesn't end, or a search made again for each row.`;
    return `${loadCostLine(cost)}. ${why} The game with the most letters is most likely the one that costs most: ${largest.id}. ${adviceOn(largest)}`;
}
