import path from 'node:path';
import createDebug from 'debug';
import { isNeverRead } from '@gameslate/sdk';
import type { PinnedSource } from '../config/build-pins.js';
import { shownProgramName } from './reading-now.js';

/*
 * The core's never-readable programs in the attach path (docs/specs/settings.md, SETTINGS-104,
 * 105). The list itself is the sdk's `NEVER_READ`; this judges a process by it and says why it
 * isn't read. Per process, not per subtree: the callers skip a refused process and keep walking
 * to its children.
 */

const log = createDebug('gameslate:never-read');
const logged = new Set<string>();

/** The program's name as a notice shows it: no path, no arguments, plain text, cut at 64
 * characters (the name is the game's own text, hostile: SETTINGS-84). */
export function shownRefusedName(program: string): string {
    const noArguments = program.trim().split(/\s/)[0] ?? '';
    const base = noArguments.split(/[/\\]/).pop() ?? noArguments;
    return shownProgramName(base) ?? 'a program';
}

/** What the screens say of a running program on the never-readable list (SETTINGS-105). */
export const neverReadNotice = (program: string) =>
    `Not read: ${shownRefusedName(program)} is never read by GameSlate.`;

/** Says in the log, once for each name, that a program was refused: its name and the word
 * refused, never its command line. */
export function logRefused(program: string): void {
    const name = shownRefusedName(program);
    if (logged.has(name)) return;
    logged.add(name);
    log('refused %s', name);
}

/** The file name of the first of `names` (executable names or paths of one process) that is on the
 * list *and* that a plugin lists among its `executableHints`: the program the player is told
 * about, a game that would otherwise have been read. A refused program no plugin names stays
 * silent: every browser on the PC is not news. */
export function namedRefusal(
    names: readonly string[],
    plugins: readonly Pick<PinnedSource, 'executableHints'>[],
): string | undefined {
    for (const name of names) {
        if (!isNeverRead(name)) continue;
        /* the file's own name: the folders above it hold the player's name and are never kept */
        const base = path.basename(name.replace(/\\/g, '/'));
        if (plugins.some(p => p.executableHints.some(h => h.toLowerCase() === base.toLowerCase())))
            return base;
    }
    return undefined;
}
