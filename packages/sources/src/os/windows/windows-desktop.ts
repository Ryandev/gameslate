import path from 'node:path';
import { guard } from '@gameslate/sdk';
import type { OsDesktop, UninstallRecord } from '../os.js';
import { installIn, readUninstallRecords } from './windows-install.js';

/** Windows' own explorer.exe, by its full path: a bare name would be looked for in the app's
 * folder first. Throws when Windows doesn't say where it lives. */
export function windowsExplorerPath(env: NodeJS.ProcessEnv): string {
    const root = env.SystemRoot;
    guard(root, 'SystemRoot is not set, so explorer.exe could not be found');
    return path.win32.join(root, 'explorer.exe');
}

/** `<folder>` of `<folder>\\app\\GameSlate.exe`, or null for any other program (UNINSTALL-09). */
export function windowsInstallFolder(execPath: string): string | null {
    const appDir = path.win32.dirname(execPath);
    const isBundle =
        path.win32.basename(execPath).toLowerCase() === 'gameslate.exe' &&
        path.win32.basename(appDir).toLowerCase() === 'app';
    return isBundle ? path.win32.dirname(appDir) : null;
}

/** Windows' desktop, reading Inno's records with `recordsIn` (a test's, or the real folder read). */
export function windowsDesktopReading(recordsIn: (folder: string) => UninstallRecord[]): OsDesktop {
    return {
        platformName: 'win32',
        pageOpener: windowsExplorerPath,
        directAttach: false,
        tray: true,
        uninstallsFromPage: true,
        installFolderOf: windowsInstallFolder,
        findInstall(execPath) {
            const folder = windowsInstallFolder(execPath);
            return folder === null
                ? { install: { kind: 'unsupported' }, uninstaller: null }
                : installIn(folder, recordsIn);
        },
        pathSeparator: '\\',
    };
}

export const windowsDesktop: OsDesktop = windowsDesktopReading(readUninstallRecords);
