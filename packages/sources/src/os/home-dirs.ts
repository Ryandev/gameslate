import path from 'node:path';

/*
 * The folders Mabel keeps under the home folder: the same on both OSes, where the installer
 * and the uninstaller already put them (INSTALLER-08, UNINSTALL-10, OSDIR-02). No other file in
 * `os/` names them (a test holds it).
 */
export const configDirOf = (home: string): string => path.join(home, '.config', 'mabel');
export const dataDirOf = (home: string): string => path.join(home, '.local', 'share', 'mabel');
export const cacheDirOf = (home: string): string => path.join(home, '.cache', 'mabel');

/* where the Linux install puts the command: its folder isn't on a fresh install's PATH (LINUXINSTALL-79, 80);
 * the web's MABEL_COMMAND says the same and a test holds them equal */
export const LINUX_MABEL_COMMAND = '~/.local/bin/mabel';
