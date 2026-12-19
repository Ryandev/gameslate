import type { OsDesktop } from '../os.js';

export const linuxDesktop: OsDesktop = {
    platformName: 'linux',
    pageOpener: 'xdg-open',
    directAttach: true,
    tray: false,
    uninstallsFromPage: false,
    pathSeparator: '/',
};
