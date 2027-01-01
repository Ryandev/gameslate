import { execFile } from 'node:child_process';
import path from 'node:path';
import { guard } from '@mabelguide/sdk';

/*
 * The Apps list's version after an update (docs/specs/updates.md, UPDATES-37, 38). Setup writes
 * the entry's DisplayVersion once; an update swaps the build in without Setup, so the running
 * build, once its first start is confirmed, writes its own version there.
 */

/** Mabel's Inno Setup AppId (Mabel.iss `AppId={{…}`); tests hold it equal to the installer's */
export const INNO_APP_ID = '{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}';
/** the entry Inno Setup makes for a per-user install */
export const APPS_LIST_KEY = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${INNO_APP_ID}_is1`;
/** the value Inno records the install folder in */
export const APP_PATH_VALUE = 'Inno Setup: App Path';
export const DISPLAY_VERSION_VALUE = 'DisplayVersion';

/** The entry's values: a string value, or null when the entry or the value isn't there. */
export interface AppsListEntry {
    read(name: string): Promise<string | null>;
    write(name: string, data: string): Promise<void>;
}

/** What `recordVersionInAppsList` did. */
export type AppsListResult = 'written' | 'already' | 'not-installed';

export interface AppsListOptions {
    entry: AppsListEntry;
    /** the folder this Mabel runs from: the installer's folder holds `app\` */
    installFolder: string;
    version: string;
}

const sameFolder = (a: string, b: string): boolean =>
    path.win32.resolve(a).toLowerCase() === path.win32.resolve(b).toLowerCase();

/** Writes `version` as the entry's DisplayVersion, only when the entry is the installer's for
 * this folder: a zip's Mabel, or another copy's, leaves it alone. */
export async function recordVersionInAppsList(opts: AppsListOptions): Promise<AppsListResult> {
    const { entry, installFolder, version } = opts;
    const appPath = await entry.read(APP_PATH_VALUE);
    if (appPath === null || !sameFolder(appPath, installFolder)) return 'not-installed';
    if ((await entry.read(DISPLAY_VERSION_VALUE)) === version) return 'already';
    await entry.write(DISPLAY_VERSION_VALUE, version);
    return 'written';
}

export type RunReg = (args: string[]) => Promise<{ code: number; out: string }>;

/* reg.exe's exit code says whether it worked; its output is never followed as a command */
const runRegExe: RunReg = args =>
    new Promise(resolve => {
        execFile('reg.exe', args, { windowsHide: true, timeout: 30_000 }, (error, out) => {
            const code = error && typeof error.code === 'number' ? error.code : error ? -1 : 0;
            resolve({ code, out });
        });
    });

/** The Inno entry's values, through reg.exe (`run` is the test's). */
export function windowsAppsListEntry(run: RunReg = runRegExe): AppsListEntry {
    return {
        async read(name) {
            const { code, out } = await run(['query', APPS_LIST_KEY, '/v', name]);
            if (code !== 0) return null;
            const line = out.split(/\r?\n/).find(l => l.trim().startsWith(`${name}    REG_SZ`));
            if (line === undefined) return null;
            return line.trim().slice(`${name}    REG_SZ    `.length).trim();
        },
        async write(name, data) {
            const { code } = await run([
                'add',
                APPS_LIST_KEY,
                '/v',
                name,
                '/t',
                'REG_SZ',
                '/d',
                data,
                '/f',
            ]);
            guard(code === 0, `reg.exe add ${name} failed (exit ${code})`);
        },
    };
}
