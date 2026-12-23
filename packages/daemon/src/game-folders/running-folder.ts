import fs from 'node:fs';
import path from 'node:path';
import { forbiddenFolderProblem, isWithin } from '@gameslate/sdk';
import { codeOf, UnreadablePath } from './folder-host.js';
import { shown, unreadableText, type PcGameFolders } from './game-folders.js';
import { steamInstallProblem } from './steam-installs.js';
import { isWindowsPath } from './windows-rule.js';

/*
 * The folder a running game lives in, as a place to build maps from (docs/specs/game-folder.md,
 * GAMEDIR-01..06). The path comes from the PC's own look at the process, never from text a
 * plugin or a request wrote; it is judged here by a stricter test than a manifest's folder gets.
 */

/** What the daemon asks of a running program: its file, and its environment as NUL-separated
 * `NAME=value`s (`Os.processes`). Each throws when the system won't say. */
export interface ProgramView {
    exePath(): string;
    environment(): string;
}

/** Where a candidate came from (GAMEDIR-01). */
export type CandidateSource = 'program' | 'appimage' | 'data-env';

export interface Candidate {
    source: CandidateSource;
    folder: string;
}

export interface Candidates {
    candidates: Candidate[];
    /** what couldn't be told, for the journal (GAMEDIR-02) */
    notes: string[];
}

/** a variable name a manifest may declare (the sdk's schema checks the same) */
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const MAX_PATH_CHARS = 4096;
const hasControl = (v: string): boolean =>
    [...v].some(c => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);

const isAbsolute = (p: string): boolean => p.startsWith('/') || isWindowsPath(p);
const dirOf = (p: string): string =>
    isWindowsPath(p) ? path.win32.dirname(p) : path.posix.dirname(p);

/* the value of `name` in a NUL-separated environment: the first, exactly named */
function envValue(environment: string, name: string): string | null {
    const prefix = `${name}=`;
    const line = environment.split('\0').find(l => l.startsWith(prefix));
    return line === undefined ? null : line.slice(prefix.length);
}

/* an absolute path of a plain length with no control character, or why not */
function plainPath(value: string): string | null {
    return value.length <= MAX_PATH_CHARS && isAbsolute(value) && !hasControl(value) ? value : null;
}

/* the program's file, or null with the reason noted: a file that was replaced while it ran reads
 * `… (deleted)` and names no folder we can trust */
function programFile(
    view: ProgramView,
    notes: string[],
    tell: (what: string, e: unknown) => void,
): string | null {
    try {
        const exe = view.exePath();
        if (exe.endsWith(' (deleted)')) notes.push("the program's file was replaced while it ran");
        else if (plainPath(exe) === null)
            notes.push("the program's file is not a plain absolute path");
        else return exe;
    } catch (e) {
        /* Recovered: no program file, no program folder; said in the notes */
        tell("where the program's file is", e);
    }
    return null;
}

/** The folders a running program may be built from (GAMEDIR-01): its own, or an AppImage's, and
 * the one the plugin's declared variable names. Reads nothing else about the process. */
export function candidateFolders(view: ProgramView, dataFolderEnv: string | undefined): Candidates {
    const notes: string[] = [];
    const candidates: Candidate[] = [];
    const tell = (what: string, e: unknown): void => {
        notes.push(`can't tell ${what}: ${e instanceof Error ? e.message : String(e)}`);
    };
    let environment: string | null = null;
    try {
        environment = view.environment();
    } catch (e) {
        /* Recovered: no environment means no AppImage or data-variable source; the program's own
         * folder is still asked below, and the note says what wasn't */
        tell("the program's environment", e);
    }
    const exe = programFile(view, notes, tell);
    /* APPIMAGE is inherited by whatever a launcher starts: it counts only for a program whose own
     * file is inside the AppDir that AppImage mounted (GAMEDIR-01) */
    const appDir = environment === null ? null : envValue(environment, 'APPDIR');
    const appImage = environment === null ? null : envValue(environment, 'APPIMAGE');
    const mounted = exe !== null && appDir !== null && isWithin(exe, appDir);
    if (mounted && appImage !== null) {
        const file = plainPath(appImage);
        if (file === null) notes.push('APPIMAGE is not a plain absolute path');
        else candidates.push({ source: 'appimage', folder: dirOf(file) });
    } else if (exe !== null) {
        candidates.push({ source: 'program', folder: dirOf(exe) });
    }
    if (dataFolderEnv !== undefined && environment !== null && ENV_NAME.test(dataFolderEnv)) {
        const value = envValue(environment, dataFolderEnv);
        const folder = value === null ? null : plainPath(value);
        if (folder !== null) candidates.push({ source: 'data-env', folder });
    }
    return { candidates, notes };
}

/** What judging a candidate found: the real folder, or why it is no game folder, in the
 * player's words (no full path in it). */
export type RunningVerdict = { kind: 'ok'; dir: string } | { kind: 'refused'; reason: string };

const refused = (reason: string): RunningVerdict => ({ kind: 'refused', reason });

/* why the resolved folder, in rule form, may not be offered, whichever way it was reached */
function problemOf(rule: string, pc: PcGameFolders): string | null {
    const { host } = pc;
    const forbidden = forbiddenFolderProblem(rule, { home: pc.home, never: pc.never });
    return forbidden ?? host.namedProblem(rule) ?? host.placeProblem(rule, pc.home) ?? null;
}

/** Judges a folder as GAMEDIR-03..05 say: resolved first, then as written and where it leads,
 * a folder and not a Steam install. A check that can't be made refuses it. */
export function judgeRunningFolder(folder: string, pc: PcGameFolders): RunningVerdict {
    const { host, homePath } = pc;
    const named = shown(folder, homePath);
    if (pc.buildFoldersProblem !== null) return refused(pc.buildFoldersProblem);
    let real: string;
    try {
        real = host.realFolder(folder);
    } catch (e) {
        /* Recovered: a folder that can't be resolved is refused with its reason */
        return refused(`${named} ${unreadableText(e, homePath)}`);
    }
    const why = [folder, real].map(p => problemOf(host.ruleForm(p), pc)).find(p => p !== null);
    if (why) return refused(`${shown(real, homePath)}: ${why}`);
    try {
        if (!fs.statSync(real).isDirectory())
            return refused(`${shown(real, homePath)} is no folder`);
        const steam = steamInstallProblem(real, homePath, host);
        if (steam) return refused(`${shown(real, homePath)}: ${steam}`);
    } catch (e) {
        /* Recovered: a check that can't be made refuses the folder, saying why */
        const detail = e instanceof UnreadablePath ? unreadableText(e, homePath) : codeOf(e);
        return refused(`${shown(real, homePath)} can't be checked (${detail})`);
    }
    return { kind: 'ok', dir: real };
}

/** Whether `child` (a folder a named subfolder or `*` leads to) is the real place inside `dir`:
 * a link leading out of the folder isn't the game's (GAMEDIR-06). */
export function staysInside(child: string, dir: string, pc: PcGameFolders): boolean {
    try {
        const real = pc.host.realFolder(child);
        return real === child && isWithin(pc.host.ruleForm(real), pc.host.ruleForm(dir));
    } catch (e) {
        /* Recovered: a subfolder that can't be resolved stays out */
        void e;
        return false;
    }
}
