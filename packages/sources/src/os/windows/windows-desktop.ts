import path from 'node:path';
import { guard } from '@gameslate/sdk';
import type { OsDesktop } from '../os.js';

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

export const windowsDesktop: OsDesktop = {
    platformName: 'win32',
    pageOpener: windowsExplorerPath,
    directAttach: false,
    tray: true,
    uninstallsFromPage: true,
    installFolderOf: windowsInstallFolder,
    pathSeparator: '\\',
};
