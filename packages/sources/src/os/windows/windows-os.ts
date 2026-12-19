import type { WindowsOs } from '../os.js';

/* Windows lists and reads processes through kernel32 (windows-memory.ts, windows-kernel32.ts),
 * which the daemon's own reader binds directly: no /proc-style view yet (docs/os.md, follow-up). */
export const windowsOs: WindowsOs = { id: 'windows', processes: null };
