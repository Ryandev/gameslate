import { parseArgs } from 'node:util';
import type { InputPick, PluginManifest } from '@gameslate/sdk';
import { runOutcome, type AssetJob, type JobEvent, type JobResult } from './job.js';
import { folderInputs, InputLimitError } from '../input-folders.js';
import { startAssetJob } from './job-worker.js';

/*
 * `gameslate extract-assets <gameId> --input <file> [--input <file> ...] | --input-dir <folder>
 * [--out-dir <dir>]`: builds a game's local assets from the player's files with its plugin's
 * sandboxed asset code, in a worker. `--wad` / `--wad-dir` are kept as older names for the same.
 */

export interface ExtractRequest {
    inputs: string[];
    /** the folder given, which inputs are named relative to */
    inputRoot?: string;
    pick: InputPick;
    outDir: string | undefined;
}

/** The file types a folder given on the command line takes: it's none of the manifest's
 * locations, so it takes their declared types only when every location declares some (one that
 * declares none takes any file, SETTINGS-52). */
export function declaredExtensions(
    locations: PluginManifest['games'][number]['inputs'],
): string[] | undefined {
    if (locations.length === 0 || !locations.every(l => l.extensions)) return undefined;
    return [...new Set(locations.flatMap(l => l.extensions ?? []))];
}

/** `subfolders`: the game's (its plugin's manifest), whose files a folder's inputs include;
 * `extensions`: the file types it declares, when every location declares them (SETTINGS-52). */
export function parseExtractArgs(
    args: readonly string[],
    subfolders: readonly string[] = [],
    extensions?: readonly string[],
): ExtractRequest | string {
    const { values } = parseArgs({
        args: args.filter(a => a !== '--'),
        options: {
            input: { type: 'string', multiple: true },
            wad: { type: 'string', multiple: true },
            'input-dir': { type: 'string' },
            'wad-dir': { type: 'string' },
            'out-dir': { type: 'string' },
        },
    });
    const files = [...(values.input ?? []), ...(values.wad ?? [])];
    const dir = values['input-dir'] ?? values['wad-dir'];
    const outDir = values['out-dir'];
    if (dir && files.length) return 'give files or a folder, not both';
    if (dir) {
        /* never fall back to another folder: a typo would quietly build from somewhere else */
        let inputs: string[];
        try {
            inputs = folderInputs(dir, subfolders, extensions);
        } catch (e) {
            if (e instanceof InputLimitError) return `${dir} ${e.message}`;
            throw e;
        }
        if (inputs.length === 0) return `no files in ${dir}`;
        return { inputs, inputRoot: dir, pick: 'folder', outDir };
    }
    /* only an output folder: the inputs are the folder the plugin offers */
    if (files.length === 0 && outDir) return { inputs: [], pick: 'folder', outDir };
    if (files.length === 0)
        return 'usage: extract-assets <game> --input <file> ... | --input-dir <folder>';
    return { inputs: files, pick: 'files', outDir };
}

function describe(e: JobEvent): string | null {
    switch (e.kind) {
        case 'started':
            return null;
        case 'listed':
            return [`${e.total} assets to build`, ...e.notes.map(n => `  note: ${n}`)].join('\n');
        case 'built':
            return `[${e.done}/${e.total}] ${e.label}`;
        case 'upToDate':
            return `[${e.done}/${e.total}] ${e.label} (up to date)`;
        case 'failed':
            return `[${e.done}/${e.total}] ${e.label} FAILED: ${e.error}`;
    }
}

/** Runs the job in a worker (the daemon's entry file), printing progress; the exit code. */
export async function runExtractJob(entryFile: string, job: AssetJob): Promise<number> {
    const running = startAssetJob(entryFile, job, {
        onEvent: e => {
            const line = describe(e);
            if (line !== null) console.log(line);
        },
        log: line => console.error(line),
    });
    process.once('SIGINT', () => {
        console.error('Cancelling after the current asset…');
        running.cancel();
    });
    const result = await running.done;
    console.log(
        `${result.built} built, ${result.upToDate} up to date, ${result.failed} failed${result.cancelled ? ', cancelled' : ''} → ${job.outDir}`,
    );
    for (const u of result.undeclaredPinCategories) console.error(`pin category: ${u.line}`);
    return exitCodeOf(result);
}

/**
 * 0 only for a run that finished with every asset built or up to date, and at least one, and
 * whose pins from the plugin's current asset code name only categories the pack declares (the
 * map is written either way; the exit code is how a plugin author's build check hears about
 * it). Pins in maps an earlier build left are reported but don't count: the current plugin
 * didn't make them, and the next build of those maps replaces them.
 */
export function exitCodeOf(result: JobResult): number {
    const built = runOutcome(result) === 'done' && result.built + result.upToDate > 0;
    const undeclared = result.undeclaredPinCategories.some(u => u.from === 'current');
    return built && !undeclared ? 0 : 1;
}
