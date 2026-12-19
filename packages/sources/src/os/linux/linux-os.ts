import type { Os } from '../os.js';
import { linuxNetwork } from './linux-network.js';
import { linuxProcesses } from './linux-processes.js';

export const linuxOs: Os = {
    id: 'linux',
    processes: linuxProcesses,
    network: linuxNetwork,
    ownReader: 'network-commands',
    bind: () => {},
};
