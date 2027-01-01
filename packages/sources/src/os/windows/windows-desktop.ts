import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { guard } from '@mabelguide/sdk';
import type { OsDesktop, UninstallRecord } from '../os.js';
import { recordVersionInAppsList, type RunReg } from './windows-apps-list.js';
import { installIn, readUninstallRecords } from './windows-install.js';

/** Windows' own explorer.exe, by its full path: a bare name would be looked for in the app's
 * folder first. Throws when Windows doesn't say where it lives. */
export function windowsExplorerPath(env: NodeJS.ProcessEnv): string {
    const root = env.SystemRoot;
    guard(root, 'SystemRoot is not set, so explorer.exe could not be found');
    return path.win32.join(root, 'explorer.exe');
}

const set = (value: string | undefined): boolean => value !== undefined && value !== '';

/** `<folder>` of `<folder>\\app\\Mabel.exe`, or null for any other program (UNINSTALL-09). */
export function windowsInstallFolder(execPath: string): string | null {
    const appDir = path.win32.dirname(execPath);
    const isBundle =
        path.win32.basename(execPath).toLowerCase() === 'mabel.exe' &&
        path.win32.basename(appDir).toLowerCase() === 'app';
    return isBundle ? path.win32.dirname(appDir) : null;
}

/** Whether `program` (fltmc.exe) ran: it needs an elevated token, so it fails for the player's
 * own session. Not run on a machine without Windows. */
function ranElevated(program: string): boolean {
    try {
        execFileSync(program, [], { stdio: 'ignore', windowsHide: true });
        return true;
    } catch {
        /* Recovered: fltmc.exe refusing is the answer it gives a session that isn't elevated */
        return false;
    }
}

/** Windows' desktop, reading Inno's records with `recordsIn`, asking whether it is elevated
 * with `probe` and starting reg.exe with `run` (a test's, or the real folder read, fltmc.exe
 * and reg.exe). */
export function windowsDesktopReading(
    recordsIn: (folder: string) => UninstallRecord[],
    probe: (program: string) => boolean = ranElevated,
    run?: RunReg,
): OsDesktop {
    return {
        platformName: 'win32',
        pageOpener: windowsExplorerPath,
        directAttach: false,
        waitsForFileInUse: true,
        tray: true,
        uninstallsFromPage: true,
        installFolderOf: windowsInstallFolder,
        findInstall(execPath) {
            const folder = windowsInstallFolder(execPath);
            return folder === null
                ? { install: { kind: 'unsupported' }, uninstaller: null }
                : installIn(folder, recordsIn);
        },
        recordInstalledVersion: ({ installFolder, version, env }) =>
            recordVersionInAppsList({ installFolder, version, env, recordsIn, run }),
        pathSeparator: '\\',
        /* the session is the player's own: only an SSH session (OpenSSH on Windows sets these)
         * has none to show a page on */
        hasScreen: env => !(set(env.SSH_CONNECTION) || set(env.SSH_TTY)),
        elevated(env) {
            const root = env.SystemRoot;
            guard(root, 'SystemRoot is not set, so fltmc.exe could not be found');
            return probe(path.win32.join(root, 'System32', 'fltmc.exe'));
        },
    };
}

export const windowsDesktop: OsDesktop = windowsDesktopReading(readUninstallRecords);
