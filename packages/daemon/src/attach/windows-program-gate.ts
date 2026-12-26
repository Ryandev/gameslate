import path from 'node:path';
import { forbiddenFolderProblem, isNeverRead } from '@gameslate/sdk';
import type { ProcessEntry } from '@gameslate/sources';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { OWN_FILES } from '../game-folders/windows-rule.js';
import { isGameSlateItself } from './never-read.js';
import { isEmulatorName, programsNamed, type WindowsProgram } from './windows-programs.js';

/*
 * The two refusals that come before any right to read is asked for (WINGAME-04), on a Windows
 * PC game: by name, from the process list, which opens nothing; then by path, once the file's path
 * is known and before the file is opened. No prompt follows a refusal.
 */

/** A running program whose file name is on the core's list, with the entries for that name. */
export interface Candidate {
    process: ProcessEntry;
    entries: WindowsProgram[];
}

/**
 * The listed programs among the running ones, judged by name alone (WINGAME-04, step one): the
 * never-readable names, an emulator's name and the daemon's own pid are left out first, and then
 * only a file name on the list goes on.
 */
export function listedCandidates(
    processes: readonly ProcessEntry[],
    ownPid: number,
    list?: readonly WindowsProgram[],
): Candidate[] {
    return processes.flatMap(process => {
        if (process.pid === ownPid) return [];
        if (isNeverRead(process.exeName) || isEmulatorName(process.exeName)) return [];
        const entries = programsNamed(process.exeName, list);
        return entries.length === 0 ? [] : [{ process, entries }];
    });
}

/** What the path step needs of the PC: the folder rule's view of it, and GameSlate's own Node. */
export interface PathContext {
    pc: Pick<PcGameFolders, 'host' | 'home' | 'never'>;
    ownNode: string;
}

/** The words a screen may use for a refused path: fixed, never the path itself. */
const SHARE = 'a network share or a path that is not a plain local one';

/**
 * Why the program at `file` (the path Windows gave) is not read, or null (WINGAME-04, step two):
 * GameSlate's own Node, Windows' own folders, `AppData` whole, a Steam folder outside its games,
 * GameSlate's own folders and a network share. The player's Downloads, Desktop and Documents are
 * not refused: the zip is unpacked there, and no plugin is handed the file.
 */
export function programPathProblem(pid: number, file: string, ctx: PathContext): string | null {
    if (isGameSlateItself(pid, file, [], ctx.ownNode)) return "GameSlate's own program";
    const { host, home } = ctx.pc;
    let rule: string;
    try {
        rule = host.ruleForm(host.realFolder(path.win32.dirname(file)));
    } catch (e) {
        /* Recovered: a path that can't be followed, or that isn't a local drive path, is
         * refused unread, with the one fixed reason */
        void e;
        return SHARE;
    }
    const never = ctx.pc.never.filter(n => n.what !== OWN_FILES);
    return forbiddenFolderProblem(rule, { home, never }) ?? host.namedProblem(rule);
}
