import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { readPluginManifest } from '@gameslate/sdk/host';
import type { DevWindows } from '../packages/daemon/src/cli/dev-windows.js';
import type { KnownEntry } from '../packages/daemon/src/install/known-plugins.js';
import {
    windowsProgramProblems,
    WindowsProgramSchema,
} from '../packages/daemon/src/attach/windows-programs.js';

/*
 * The developer build for Windows PC games (docs/specs/windows-games.md, WINGAME-20): what
 * `tools/dev-windows-main.ts` takes on its command line. Only the list's source and the pinned
 * check change from the shipped build: the list is a file given here, and the one plugin folder
 * given here is the plugin it treats as the release's own. It is not in any release, installer or
 * tester zip, and the shipped entry has no way to take a list.
 */

export const DEV_WINDOWS_BANNER =
    'GameSlate DEVELOPER BUILD for Windows PC games: for the developers who check a game, not a release. It reads only the plugin folder and the program list it was started with, on this computer only, with its own settings (but the maps and downloads shared with the installed GameSlate).';

export const DEV_WINDOWS_USAGE =
    'usage: node gameslate-dev-windows.mjs --programs <list.json> --plugin <plugin folder> [--config <settings folder>]';

const FLAGS = ['--programs', '--plugin', '--config'] as const;

/** The flags and what follows each; or why the line can't be used. */
function flagsOf(args: readonly string[]): Map<string, string> | string {
    const out = new Map<string, string>();
    for (let i = 0; i < args.length; i += 2) {
        const flag = args[i];
        const value = args[i + 1];
        if (flag === undefined || !FLAGS.some(f => f === flag) || out.has(flag))
            return `${flag ?? ''} isn't an option (once each)`;
        if (value === undefined || value.startsWith('--')) return `${flag} needs a value`;
        out.set(flag, value);
    }
    return out;
}

/* the plugin folder's manifest, as the index entry the pinned check compares against */
function knownOf(folder: string): KnownEntry | string {
    const read = readPluginManifest(folder);
    if ('problem' in read) return `${folder}: ${read.problem}`;
    const { manifest } = read;
    const zip = `${manifest.id}-${manifest.version}.zip`;
    return {
        id: manifest.id,
        repo: 'developer/local',
        version: manifest.version,
        url: `https://github.com/developer/local/releases/download/v${manifest.version}/${zip}`,
        sha256: '0'.repeat(64),
        manifest,
    };
}

/** What the developer build is started with, from its command line; or what is wrong with it.
 * An entry with any problem against the plugin folder stops the start: a developer is told, not
 * left with an entry quietly left out. */
export function devWindowsFrom(args: readonly string[]): DevWindows | { error: string } {
    const flags = flagsOf(args);
    if (typeof flags === 'string') return { error: `${flags}\n${DEV_WINDOWS_USAGE}` };
    const programsFile = flags.get('--programs');
    const folder = flags.get('--plugin');
    if (programsFile === undefined || folder === undefined)
        return { error: `--programs and --plugin are both needed\n${DEV_WINDOWS_USAGE}` };
    const known = knownOf(path.resolve(folder));
    if (typeof known === 'string') return { error: known };
    const text = readJson(programsFile);
    if ('why' in text) return { error: `${programsFile} can't be used: ${text.why}` };
    const listed = z.array(WindowsProgramSchema).safeParse(text.value);
    if (!listed.success) return { error: `${programsFile} isn't a list of programs` };
    const problems = windowsProgramProblems(listed.data, [known]);
    if (problems.length > 0) return { error: problems.join('\n') };
    return {
        programs: listed.data,
        known: [known],
        pluginFolder: path.resolve(folder),
        configDir: path.resolve(flags.get('--config') ?? path.join(os.homedir(), '.gameslate-dev')),
        banner: DEV_WINDOWS_BANNER,
    };
}

/** What the entry does with its command line. A worker thread (an extraction job, a tray, a
 * builder) runs this same file with no command line of its own: it goes straight to `run`, with
 * no developer build, never to the flags check that would stop it at once. The main thread parses
 * its flags, and says what is wrong with them. */
export function enterDevWindows(
    args: readonly string[],
    isMainThread: boolean,
    run: (dev?: DevWindows) => void,
    fail: (message: string) => void,
): void {
    if (!isMainThread) return run();
    const dev = devWindowsFrom(args);
    if ('error' in dev) return fail(dev.error);
    run(dev);
}

function readJson(file: string): { value: unknown } | { why: string } {
    try {
        return { value: JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch (e) {
        /* Recovered: a file that can't be read or parsed is not a list: said by the caller, with
         * why (not found, not JSON) */
        return { why: e instanceof Error ? e.message : String(e) };
    }
}
