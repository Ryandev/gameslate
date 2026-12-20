import path from 'node:path';

/*
 * The folders GameSlate keeps under the home folder: the same on both OSes, where the installer
 * and the uninstaller already put them (INSTALLER-08, UNINSTALL-10, OSDIR-02). No other file in
 * `os/` names them (a test holds it).
 */
export const configDirOf = (home: string): string => path.join(home, '.config', 'gameslate');
export const dataDirOf = (home: string): string => path.join(home, '.local', 'share', 'gameslate');
export const cacheDirOf = (home: string): string => path.join(home, '.cache', 'gameslate');
