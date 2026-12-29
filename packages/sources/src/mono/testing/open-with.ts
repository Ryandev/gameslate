import type { MemoryReader } from '../../memory.js';
import { currentOs } from '../../os/current.js';
import { childrenOf } from '../../os/os.js';

/** Opens the process that has `library` loaded: `pid`, or one it started (Proton starts several). */
export function openWith(library: string, pid: number): MemoryReader | null {
    const { processes } = currentOs();
    const opened = processes.openMemory(pid);
    if ('findModule' in opened) {
        if (opened.findModule(library)) return opened;
        opened.close();
    }
    for (const child of childrenOf(processes, pid)) {
        const found = openWith(library, child.pid);
        if (found) return found;
    }
    return null;
}
