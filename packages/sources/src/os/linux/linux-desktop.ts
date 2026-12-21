import type { OsDesktop } from '../os.js';

export const linuxDesktop: OsDesktop = {
    platformName: 'linux',
    pageOpener: () => 'xdg-open',
    directAttach: true,
    tray: false,
    uninstallsFromPage: false,
    installFolderOf: () => {
        throw new Error('Linux has no installer to find: uninstallsFromPage is false');
    },
    findInstall: () => ({ install: { kind: 'unsupported' }, uninstaller: null }),
    pathSeparator: '/',
};
