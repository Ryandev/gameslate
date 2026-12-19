import type { Os } from '../os.js';
import { linuxProcesses } from './linux-processes.js';

export const linuxOs: Os = {
    id: 'linux',
    processes: linuxProcesses,
    ownReader: 'network-commands',
    bind: () => {},
};
