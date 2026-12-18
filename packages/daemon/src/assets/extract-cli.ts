import { parseArgs } from 'node:util';
import path from 'node:path';
import { declaredFiles, declaresFile, type InputPick, type PluginManifest } from '@gameslate/sdk';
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

/** The files a folder given on the command line hands over: it's none of the manifest's
 * locations, so it takes what any of them declares (FILES-04). */
export function gamePatterns(locations: PluginManifest['games'][number]['inputs']): string[] {
    return [...new Set(locations.flatMap(l => declaredFiles(l)))];
}

/* Whether a file named on the command line is one the game's patterns declare by its name,
 * wherever it sits: it's in no picked folder, so any pattern's name part may take it. */
const namedFileDeclared = (patterns: readonly string[], file: string): boolean =>
    patterns.some(p => declaresFile([p.slice(p.lastIndexOf('/') + 1)], '', path.basename(file)));

/* A folder given: its declared files, never another folder's (a typo would quietly build from
 * somewhere else). */
function folderRequest(
    dir: string,
    patterns: readonly string[],
    outDir: string | undefined,
): ExtractRequest | string {
    let inputs: string[];
    try {
        inputs = folderInputs(dir, patterns);
    } catch (e) {
        if (e instanceof InputLimitError) return `${dir} ${e.message}`;
        throw e;
    }
    if (inputs.length === 0)
        return `no files in ${dir} that the plugin reads (${patterns.join(', ')})`;
    return { inputs, inputRoot: dir, pick: 'folder', outDir };
}

/** `patterns`: the files the game's plugin declares (FILES-04): the only ones a folder given
 * hands over, and the only names a file given may have. */
export function parseExtractArgs(
    args: readonly string[],
    patterns: readonly string[],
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
    if ((dir || files.length) && patterns.length === 0)
        return 'the plugin lists no files it reads for this game, so none can be given';
    if (dir) return folderRequest(dir, patterns, outDir);
    /* only an output folder: the inputs are the folder the plugin offers */
    if (files.length === 0 && outDir) return { inputs: [], pick: 'folder', outDir };
    if (files.length === 0)
        return 'usage: extract-assets <game> --input <file> ... | --input-dir <folder>';
    /* refused, never dropped: the player named it */
    const undeclared = files.find(f => !namedFileDeclared(patterns, f));
    if (undeclared !== undefined)
        return `${undeclared}: the plugin doesn't list this file among those it reads (${patterns.join(', ')})`;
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
