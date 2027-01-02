import type { Os, OpenRefused } from '../os.js';
import { linuxDesktop } from './linux-desktop.js';
import { LINUX_MABEL_COMMAND } from '../home-dirs.js';
import { linuxDirs } from './linux-dirs.js';
import { linuxNetwork } from './linux-network.js';
import { linuxProcesses } from './linux-processes.js';
import path from 'node:path';

/* Linux reads a game through /proc, not by opening an emulator, so this is said only by a
 * refusal that isn't built; it names no Windows */
function linuxRefusalText(exeName: string, refusal: OpenRefused): string {
    return `${exeName} couldn't be opened for reading (${refusal.refused}${refusal.code === undefined ? '' : `, error ${refusal.code}`})`;
}

export const linuxOs: Os = {
    id: 'linux',
    processes: linuxProcesses,
    network: linuxNetwork,
    desktop: linuxDesktop,
    dirs: linuxDirs,
    refusalText: linuxRefusalText,
    isFileNamed: (filePath, name) => path.posix.basename(filePath) === name,
    mabelCommand: () => LINUX_MABEL_COMMAND,
    ownReader: 'network-commands',
    bind: () => {},
};
