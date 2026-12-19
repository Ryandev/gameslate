import type { Os } from '../os.js';

/* macOS reads no other process's memory (decided 2026-12-12, #22: no re-signing, emulated games
 * only through RetroArch's network commands), so it has no process view. */
export const macosOs: Os = { id: 'macos', processes: null };
