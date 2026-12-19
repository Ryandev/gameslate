import type { OsDesktop } from '../os.js';

export const windowsDesktop: OsDesktop = {
    platformName: 'win32',
    pageOpener: 'explorer.exe',
    directAttach: false,
    tray: true,
    uninstallsFromPage: true,
    pathSeparator: '\\',
};
