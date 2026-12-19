import type { LinuxOs } from '../os.js';
import { linuxProcesses } from './linux-processes.js';

export const linuxOs: LinuxOs = { id: 'linux', processes: linuxProcesses };
