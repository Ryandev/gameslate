import type { Os, OpenRefused } from '../os.js';
import { gameOpener } from './windows-game.js';
import { programOpener } from './windows-program.js';
import { loadKernel32 } from './windows-kernel32.js';
import type { Kernel32 } from './windows-memory.js';
import { windowsDesktop } from './windows-desktop.js';
import { windowsDirs } from './windows-dirs.js';
import { windowsNetwork } from './windows-network.js';
import { createWindowsProcesses } from './windows-processes.js';
import { guard } from '@mabelguide/sdk';
import path from 'node:path';

/* the refusals, in Windows' terms (WINMEM-07) */
export function windowsRefusalText(exeName: string, refusal: OpenRefused): string {
    if (refusal.refused === 'access-denied') {
        /* never "start Mabel as administrator": it and its plugins would get those rights */
        return `${exeName} runs as administrator, so Mabel can't read it. Start it as yourself (not "Run as administrator").`;
    }
    return `Windows wouldn't open ${exeName} for reading (error ${refusal.code ?? 'unknown'})`;
}

/** Windows, with its kernel32 bound by `kernel32` on `bind()` or the first process question. */
export function createWindowsOs(kernel32: () => Kernel32, ownPid: number = process.pid): Os {
    let bound: Kernel32 | null = null;
    const k32 = (): Kernel32 => (bound ??= kernel32());
    return {
        id: 'windows',
        processes: createWindowsProcesses(k32, ownPid),
        network: windowsNetwork,
        desktop: windowsDesktop,
        dirs: windowsDirs,
        refusalText: windowsRefusalText,
        isFileNamed: (filePath, name) =>
            path.win32.basename(filePath).toLowerCase() === name.toLowerCase(),
        /* the install has no `mabel` on the PATH: the program is app\Mabel.exe in the install folder, which is
         * this very process, and a folder with a space needs its quotes */
        mabelCommand: () => `"${process.execPath}"`,
        ownReader: 'process-memory',
        games: {
            programs: pid => programOpener(k32())(pid),
            games: run => gameOpener(k32())(run),
        },
        bind: () => void k32(),
    };
}

/** Windows through koffi's native file at `koffiPath`, which sits beside the bundle (WINMEM-09).
 * Without a path the first process question fails, naming what is missing. */
export function windowsOsThrough(koffiPath: string | undefined): Os {
    return createWindowsOs(() => {
        guard(
            koffiPath !== undefined,
            "the path of koffi.node wasn't given when the OS was started (startOs), so Windows' processes can't be read",
        );
        return loadKernel32(koffiPath);
    });
}
