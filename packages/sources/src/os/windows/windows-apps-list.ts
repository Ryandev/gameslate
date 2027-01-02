import { execFile } from 'node:child_process';
import path from 'node:path';
import { guard } from '@mabelguide/sdk';
import type { UninstallRecord, VersionRecord } from '../os.js';
import { INNO_APP_ID, installIn } from './windows-install.js';

/*
 * The Apps list's version after an update (docs/specs/updates.md, UPDATES-37, 38). Setup writes
 * the entry's DisplayVersion once; an update swaps the build in without Setup, so the running
 * build, once its first start is confirmed, writes its own version there.
 */

/** the entry Inno Setup makes for a per-user install */
export const APPS_LIST_KEY = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${INNO_APP_ID}_is1`;
/** the value Inno records the install folder in */
const APP_PATH_VALUE = 'Inno Setup: App Path';
const DISPLAY_VERSION_VALUE = 'DisplayVersion';
const REG_TIMEOUT_MS = 30_000;

export interface RegResult {
    code: number;
    out: string;
}
/** Starts `program` (reg.exe by its full path) with `args`; a test's stands in for it. */
export type RunReg = (program: string, args: string[]) => Promise<RegResult>;

/** Windows' own reg.exe, by its full path from `SystemRoot` (a bare name is looked for in the
 * working folder first); null when `SystemRoot` is missing or isn't a full path. */
export function regExePath(env: NodeJS.ProcessEnv): string | null {
    const root = env.SystemRoot;
    if (root === undefined || !/^[A-Za-z]:[\\/]/.test(root)) return null;
    return path.win32.join(root, 'System32', 'reg.exe');
}

/* reg.exe's exit code says whether it worked; its output is never followed as a command. Its
 * text is in the console's code page: `latin1` keeps one character per byte, never a guess. */
export const runRegExe: RunReg = (program, args) =>
    new Promise(resolve => {
        execFile(
            program,
            args,
            { windowsHide: true, timeout: REG_TIMEOUT_MS, encoding: 'latin1' },
            (error, out) => {
                if (error === null) return resolve({ code: 0, out });
                const { code } = error;
                resolve({ code: typeof code === 'number' ? code : -1, out });
            },
        );
    });

/* A folder as it survives reg.exe's code page: every run of characters outside ASCII (bytes of
 * an accent, whatever the page made of it) or `?` (what a page without it prints) is one `?`.
 * A path has no `?` of its own. */
const comparable = (folder: string): string =>
    path.win32
        .resolve(folder)
        .toLowerCase()
        .replace(/(?:[^\x20-\x7e]|\?)+/g, '?');

/** A value of the entry as a string, or null when the entry or the value isn't there. */
async function readValue(run: RunReg, program: string, name: string): Promise<string | null> {
    const { code, out } = await run(program, ['query', APPS_LIST_KEY, '/v', name]);
    if (code !== 0) return null;
    const prefix = `${name}    REG_SZ    `;
    const row = out.split(/\r?\n/).find(line => line.trim().startsWith(`${name}    REG_SZ`));
    return row === undefined ? null : row.trim().slice(prefix.length).trim();
}

export interface RecordVersionOptions {
    /** the folder this Mabel runs from: the installer's folder holds `app\` */
    installFolder: string;
    version: string;
    env: NodeJS.ProcessEnv;
    recordsIn: (folder: string) => UninstallRecord[];
    run?: RunReg;
}

/** Writes `version` as the entry's DisplayVersion, only when this folder is the installer's
 * (it holds Inno's record naming Mabel) and the entry's App Path says this folder: a zip's
 * Mabel, or another copy's, leaves it alone. */
export async function recordVersionInAppsList(opts: RecordVersionOptions): Promise<VersionRecord> {
    const { installFolder, version, env, recordsIn, run = runRegExe } = opts;
    const program = regExePath(env);
    if (program === null) return 'unsupported';
    if (installIn(installFolder, recordsIn).install.kind !== 'installer') return 'not-installed';
    /* the folder holding a record doesn't say the entry is this folder's: a second install
     * elsewhere owns the entry, and leaves this folder's record behind */
    const appPath = await readValue(run, program, APP_PATH_VALUE);
    if (appPath === null || comparable(appPath) !== comparable(installFolder))
        return 'not-installed';
    if ((await readValue(run, program, DISPLAY_VERSION_VALUE)) === version) return 'already';
    const { code } = await run(program, [
        'add',
        APPS_LIST_KEY,
        '/v',
        DISPLAY_VERSION_VALUE,
        '/t',
        'REG_SZ',
        '/d',
        version,
        '/f',
    ]);
    guard(code === 0, `reg.exe add ${DISPLAY_VERSION_VALUE} failed (exit ${code})`);
    return 'written';
}
