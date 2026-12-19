import type { Os } from '../os.js';
import { linuxDesktop } from './linux-desktop.js';
import { linuxNetwork } from './linux-network.js';
import { linuxProcesses } from './linux-processes.js';

export const linuxOs: Os = {
    id: 'linux',
    processes: linuxProcesses,
    network: linuxNetwork,
    desktop: linuxDesktop,
    ownReader: 'network-commands',
    bind: () => {},
};
