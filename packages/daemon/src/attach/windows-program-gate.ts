import path from 'node:path';
import { isNeverRead, isWithin } from '@gameslate/sdk';
import type { ProcessEntry } from '@gameslate/sources';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import { UnreadablePath } from '../game-folders/folder-host.js';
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
const UNREADABLE = "its folder can't be read";
const STEAM = "Steam's own folders";

/** The path step's answer: the file's real path, or why not (and what went wrong, for the log). */
export type PathVerdict = { real: string } | { refused: string; cause?: Error };

/* Steam keeps its logins and its client under a folder named Steam: below one, only a game
 * folder in `steamapps\common` is a place to read a program from (WINGAME-04) */
function steamProblem(rule: string): string | null {
    const parts = rule.split('/').slice(1);
    for (let i = parts.indexOf('steam'); i >= 0; i = parts.indexOf('steam', i + 1)) {
        const below = parts.slice(i + 1);
        if (below[0] !== 'steamapps' || below[1] !== 'common' || below.length < 3) return STEAM;
    }
    return null;
}

/* the places Windows and an account keep their own, by their names wherever they are */
function namedProblem(rule: string): string | null {
    const parts = rule.split('/').slice(1);
    if (parts.includes('$recycle.bin') || parts.includes('system volume information'))
        return "Windows' own files";
    for (let i = parts.indexOf('users'); i >= 0; i = parts.indexOf('users', i + 1)) {
        const below = parts[i + 2];
        if (below === 'appdata') return "your apps' settings and data (AppData)";
        if (below === '.ssh') return 'your SSH keys';
    }
    return steamProblem(rule);
}

/**
 * Where the program at `file` (the path Windows gave) really is, or why it is not read
 * (WINGAME-04, step two): resolved once through the folder rule, links followed, and that one
 * path is what is judged and then opened. Refused when it lies inside a never-readable place
 * (Windows' own folders, `AppData`, GameSlate's own folders, Steam's), is GameSlate's own Node, or
 * is on a network share; never because its folder merely *holds* such a place. The player's
 * Downloads, Desktop and Documents are not refused: the zip is unpacked there, and no plugin is
 * handed the file.
 */
export function programPathProblem(pid: number, file: string, ctx: PathContext): PathVerdict {
    const { host } = ctx.pc;
    let real: string;
    try {
        real = host.realFolder(file);
    } catch (e) {
        /* Recovered: a path that can't be followed is refused unread; the cause stays for the
         * journal, and the words say share only when that is what it was */
        const cause = e instanceof Error ? e : new Error(String(e));
        const share = e instanceof UnreadablePath && /share|plain/.test(e.why);
        return { refused: share ? SHARE : UNREADABLE, cause };
    }
    if (isGameSlateItself(pid, real, [], ctx.ownNode))
        return { refused: "GameSlate's own program" };
    let rule: string;
    try {
        rule = host.ruleForm(path.win32.dirname(real));
    } catch (e) {
        /* Recovered: a resolved path that isn't a local drive path is refused, as a share */
        return { refused: SHARE, cause: e instanceof Error ? e : new Error(String(e)) };
    }
    const never = ctx.pc.never.filter(n => n.what !== OWN_FILES);
    const inside = never.find(n => isWithin(rule, n.folder));
    if (inside) return { refused: `that's ${inside.what}` };
    const named = namedProblem(rule);
    return named === null ? { real } : { refused: `that's ${named}` };
}
