import fs from 'node:fs';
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
/* what Linux appends to a running program's name once its file was replaced */
const DELETED_SUFFIX = / \(deleted\)$/;

/** A running program's path as it was before its file was replaced, by an update say. */
export const withoutDeleted = (exePath: string): string => exePath.replace(DELETED_SUFFIX, '');

/** Whether a plugin names the program of file name `program`, in any case of letters. */
export const isHinted = (plugin: Pick<PinnedSource, 'executableHints'>, program: string): boolean =>
    plugin.executableHints.some(h => h.toLowerCase() === program.toLowerCase());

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
        const base = path.basename(withoutDeleted(name.replace(/\\/g, '/')));
        if (plugins.some(p => isHinted(p, base))) return base;
    }
    return undefined;
}

/** A process the matcher refuses: nothing of it is matched, opened or recorded, and the caller
 * walks on to its children. `refusedProgram` is set only when a plugin names the program. */
export interface Refusal {
    refused: true;
    refusedProgram?: string;
}

/** The refusal for a process whose executable and mapped PE images are `names`: refused when any
 * one of them is on the list, decided once, before any way of matching it runs (SETTINGS-104). */
export function neverReadRefusal(
    names: readonly string[],
    plugins: readonly Pick<PinnedSource, 'executableHints'>[],
): Refusal | null {
    if (!names.some(isNeverRead)) return null;
    const refusedProgram = namedRefusal(names, plugins);
    return refusedProgram === undefined ? { refused: true } : { refused: true, refusedProgram };
}

/**
 * Whether a process is GameSlate itself (a launch wrapper, `gameslate run -- <game>`): the same
 * script as this daemon. A wrapper carries the game's ROM on its command line and copies of the
 * game's RAM from its own search, so reading it as the game streams a stale copy (2026-12-01,
 * Dr. Mario under RetroArch on a machine without Yama).
 */
export function isGameSlateProcess(
    args: readonly string[],
    ownScript: string | undefined,
): boolean {
    return ownScript !== undefined && args[1] === ownScript;
}

const realPathOf = (file: string): string => {
    const cleaned = file.replace(DELETED_SUFFIX, '');
    try {
        return fs.realpathSync(cleaned);
    } catch {
        /* Recovered: a file that can't be resolved is compared by the name it was given */
        return cleaned;
    }
};
/* case ignored on every system: Windows paths are, and a Linux path that differs only in case
 * from GameSlate's own Node is refused too, which costs nothing */
const comparable = (file: string): string => file.toLowerCase();

let ownNode: string | undefined;
/** The real path of the Node that runs this daemon: GameSlate's bundled one when deployed
 * (`~/.local/share/gameslate/node/bin/node`, `app\\node\\node.exe` on older Windows builds). */
export function ownNodePath(): string {
    ownNode ??= comparable(realPathOf(process.execPath));
    return ownNode;
}

/** GameSlate by identity, not by name (SETTINGS-104): the daemon's own pid, a wrapper (it runs the
 * daemon's script) or any process running the daemon's own Node binary. */
export function isGameSlateItself(
    pid: number,
    exePath: string,
    args: readonly string[],
    own: string,
): boolean {
    if (pid === process.pid || isGameSlateProcess(args, process.argv[1])) return true;
    return own !== '' && comparable(realPathOf(exePath)) === own;
}
