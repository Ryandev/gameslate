import { parseArgs } from 'node:util';
import path from 'node:path';
import {
    declaredFiles,
    declaresFile,
    FILE_LINES_INTRO,
    fileLines,
    gamesFileGrants,
    type InputPick,
    type PluginManifest,
} from '@mabelguide/sdk';
import { runOutcome, type AssetJob, type JobEvent, type JobResult } from './job.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import {
    folderInputs,
    InputLimitError,
    offeredInputs,
    type ReadableInputs,
} from '../game-folders/input-folders.js';
import { startAssetJob } from './job-worker.js';

/*
 * `mabel extract-assets <gameId> --input <file> [--input <file> ...] | --input-dir <folder>
 * [--out-dir <dir>]`: builds a game's local assets from the player's files with its plugin's
 * sandboxed asset code, in a worker. `--wad` / `--wad-dir` are kept as older names for the same.
 */

export interface ExtractRequest {
    inputs: string[];
    /** the folder given, which inputs are named relative to */
    inputRoot?: string;
    pick: InputPick;
    /** builds only some of the game's assets: the run drops none an earlier one built
     * (SETTINGS-103) */
    partial: boolean;
    /** `--part`: build only these parts of the game (ASSETS-80); given, the run is partial */
    onlyParts?: string[];
    outDir: string | undefined;
}

/** The files a folder given on the command line hands over: it's none of the manifest's
 * locations, so it takes what any of them declares (FILES-04). */
export function gamePatterns(locations: PluginManifest['games'][number]['inputs']): string[] {
    return [...new Set(locations.flatMap(l => declaredFiles(l)))];
}

/** What the game's plugin reads, printed before a build as the cog shows it (FILES-06): the
 * player's own command asks no yes, but says what it hands over. */
export function readsText(locations: PluginManifest['games'][number]['inputs']): string[] {
    const grants = gamesFileGrants([{ inputs: locations }]);
    if (grants.length === 0) return ['The plugin lists no files it reads for this game.'];
    return [FILE_LINES_INTRO, ...fileLines(grants).map(l => `  ${l.folder}: ${l.files}`)];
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
    return { inputs, inputRoot: dir, pick: 'folder', partial: false, outDir };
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
            part: { type: 'string', multiple: true },
        },
    });
    const parts = values.part ?? [];
    const request = requestFrom(
        {
            files: [...(values.input ?? []), ...(values.wad ?? [])],
            dir: values['input-dir'] ?? values['wad-dir'],
            outDir: values['out-dir'],
            asksParts: parts.length > 0,
        },
        patterns,
    );
    return typeof request === 'string' || parts.length === 0
        ? request
        : { ...request, partial: true, onlyParts: parts };
}

/* What was given, as a request, or why not. `asksParts`: `--part` was given, which alone is a
 * request too (the inputs are then the folder the plugin offers). */
function requestFrom(
    given: {
        files: string[];
        dir: string | undefined;
        outDir: string | undefined;
        asksParts: boolean;
    },
    patterns: readonly string[],
): ExtractRequest | string {
    const { files, dir, outDir } = given;
    if (dir && files.length) return 'give files or a folder, not both';
    if ((dir || files.length) && patterns.length === 0)
        return 'the plugin lists no files it reads for this game, so none can be given';
    if (dir) return folderRequest(dir, patterns, outDir);
    /* only an output folder or parts: the inputs are the folder the plugin offers */
    if (files.length === 0 && (outDir || given.asksParts))
        return { inputs: [], pick: 'folder', partial: false, outDir };
    if (files.length === 0)
        return 'usage: extract-assets <game> --input <file> ... | --input-dir <folder>';
    /* refused, never dropped: the player named it */
    const undeclared = files.find(f => !namedFileDeclared(patterns, f));
    if (undeclared !== undefined)
        return `${undeclared}: the plugin doesn't list this file among those it reads (${patterns.join(', ')})`;
    /* the player named only some of the game's files (SETTINGS-103) */
    return { inputs: files, pick: 'files', partial: true, outDir };
}

/* Whether a folder given reads from a partial location (SETTINGS-103): the locations whose
 * files it holds, as the cog's pick carries its location's `partial`. One partial among them
 * makes the run partial: it then drops nothing. */
function folderIsPartial(game: PluginManifest['games'][number], dir: string): boolean {
    return game.inputs.some(l => {
        if (!l.partial) return false;
        try {
            return folderInputs(dir, declaredFiles(l)).length > 0;
        } catch (e) {
            if (!(e instanceof InputLimitError)) throw e;
            /* Recovered: over a limit it holds files of the location, which counts as holding some */
            return true;
        }
    });
}

/** The player's switches over the folders a plugin offers. */
export interface FolderSwitches {
    /** why the folder may not be built from (SETTINGS-76), or null */
    problem(folder: string): string | null;
    /** its files less those in a folder switched off inside it (FILES-43), or why none is left */
    withoutOff(read: ReadableInputs): ReadableInputs | string;
}

/** The job's inputs: the files or folder given, else the folder the plugin offers; or why
 * not. */
export function extractInputs(
    game: PluginManifest['games'][number],
    args: readonly string[],
    pc: PcGameFolders,
    /** what the player switched off, asked only of a folder the plugin offers */
    switches: FolderSwitches = { problem: () => null, withoutOff: read => read },
):
    | (Pick<AssetJob, 'inputs' | 'inputRoot' | 'checkedDirs' | 'pick' | 'partial' | 'onlyParts'> & {
          outDir?: string;
      })
    | string {
    const given = args.length ? parseExtractArgs(args, gamePatterns(game.inputs)) : null;
    if (typeof given === 'string') return given;
    if (given?.inputs.length) return givenInputs(game, given);
    if (pc.buildFoldersProblem !== null) return pc.buildFoldersProblem;
    const offered = offeredInputs(game, pc);
    if (!offered)
        return `None of the folders the plugin offers for ${game.id} exist; give --input-dir.`;
    if (typeof offered === 'string') return `The plugin for ${game.id} ${offered}.`;
    const refused = switches.problem(offered.folder);
    if (refused) return `${offered.folder}: ${refused}.`;
    const read = switches.withoutOff(offered);
    if (typeof read === 'string') return `${offered.folder}: ${read}.`;
    return {
        inputs: read.inputs,
        inputRoot: offered.dir,
        checkedDirs: read.checkedDirs,
        pick: 'folder',
        partial: offered.partial,
        outDir: given?.outDir,
        ...partsAsked(given),
    };
}

/* `--part` makes any build partial (ASSETS-80): it drops nothing an earlier build made. */
function partsAsked(given: ExtractRequest | null): { onlyParts?: string[]; partial?: true } {
    return given?.onlyParts ? { onlyParts: given.onlyParts, partial: true } : {};
}

/* The files or folder given: a folder is as partial as the location it reads (SETTINGS-103). */
function givenInputs(game: PluginManifest['games'][number], given: ExtractRequest) {
    if (given.pick !== 'folder' || given.inputRoot === undefined) return given;
    return { ...given, partial: given.partial || folderIsPartial(game, given.inputRoot) };
}

function describe(e: JobEvent): string | null {
    switch (e.kind) {
        case 'started':
        case 'putOff':
        case 'resting':
        case 'listsWritten':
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
