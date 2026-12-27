import fs from 'node:fs';
import path from 'node:path';
import { dataFolderEnvProblem, forbiddenFolderProblem, isWithin } from '@gameslate/sdk';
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
export type CandidateSource = 'program' | 'appimage' | 'data-env' | 'run';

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

/* The program's own folder, or an AppImage's. APPIMAGE is inherited by whatever a launcher
 * starts: it counts only for a program whose own file is inside the AppDir that AppImage mounted,
 * and an empty or root AppDir holds every program, so it holds none (GAMEDIR-01). */
function programCandidate(
    exe: string | null,
    environment: string | null,
    notes: string[],
): Candidate | null {
    if (exe === null) return null;
    const appDirValue = environment === null ? null : envValue(environment, 'APPDIR');
    const appDir = appDirValue === null ? null : plainPath(appDirValue);
    const appImage = environment === null ? null : envValue(environment, 'APPIMAGE');
    if (appDir === null || appDir === '/' || appImage === null || !isWithin(exe, appDir))
        return { source: 'program', folder: dirOf(exe) };
    const file = plainPath(appImage);
    if (file === null) notes.push('APPIMAGE is not a plain absolute path');
    return file === null ? null : { source: 'appimage', folder: dirOf(file) };
}

/* the folder the declared variable holds, when its name is one a plugin may declare and its value
 * is a plain absolute path (GAMEDIR-01, 14) */
function dataCandidate(environment: string | null, name: string | undefined): Candidate | null {
    if (name === undefined || environment === null) return null;
    if (!ENV_NAME.test(name) || dataFolderEnvProblem(name) !== null) return null;
    const value = envValue(environment, name);
    const folder = value === null ? null : plainPath(value);
    return folder === null ? null : { source: 'data-env', folder };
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
    const program = programCandidate(exe, environment, notes);
    if (program !== null) candidates.push(program);
    const data = dataCandidate(environment, dataFolderEnv);
    if (data !== null) candidates.push(data);
    return { candidates, notes };
}

/** The folder of a PC game's file whose path the daemon itself checked (GAMEDIR-40): the one
 * candidate, when it is a plain absolute path. Nothing is asked of the process. */
export function runCandidate(exePath: string): Candidates {
    const plain = plainPath(exePath);
    return {
        candidates: plain === null ? [] : [{ source: 'run', folder: dirOf(plain) }],
        notes: plain === null ? ["the checked program's path is not a plain absolute path"] : [],
    };
}

/** What judging a candidate found: the real folder, or why it is no game folder, in the
 * player's words (no full path in it). */
export type RunningVerdict =
    | { kind: 'ok'; dir: string }
    /** `place`: the rule refused the place itself (Downloads, a hidden folder), the one refusal
     * that moving the game's folder cures */
    | { kind: 'refused'; reason: string; place?: true };

const refused = (reason: string): RunningVerdict => ({ kind: 'refused', reason });

/* why the resolved folder, in rule form, may not be offered, whichever way it was reached */
function problemOf(rule: string, pc: PcGameFolders): string | null {
    const { host } = pc;
    const forbidden = forbiddenFolderProblem(rule, { home: pc.home, never: pc.never });
    return forbidden ?? host.namedProblem(rule) ?? host.placeProblem(rule, pc.home) ?? null;
}

/* why `real` is GameSlate's own folder or holds it, wherever the config folder was put
 * (GAMEDIR-04), or null; a config folder that can't be resolved can't be judged: refused */
function ownFolderProblem(real: string, pc: PcGameFolders): string | null {
    const own = pc.running?.ownFolder;
    if (own === undefined) return null;
    try {
        const mine = pc.host.ruleForm(pc.host.realFolder(own));
        const there = pc.host.ruleForm(real);
        return isWithin(there, mine) || isWithin(mine, there) ? "GameSlate's own settings" : null;
    } catch (e) {
        /* Recovered: refused, since GameSlate's own folder can't be told apart from this one */
        void e;
        return "GameSlate's own folder can't be checked";
    }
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
    if (why) return { kind: 'refused', reason: `${shown(real, homePath)}: ${why}`, place: true };
    const mine = ownFolderProblem(real, pc);
    if (mine) return refused(`${shown(real, homePath)}: ${mine}`);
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

/** Why a subfolder of `dir` a pattern names or a `*` reaches (`child`, `label` as the plugin
 * writes it) may not be read with it, or null: it must be the real place inside `dir` (a link
 * leading out isn't the game's) and be judged exactly as the folder itself is, so a Steam
 * install, a Wine prefix's users or a never-read place inside the folder is refused as it would
 * be on its own (GAMEDIR-06). A subfolder not there, or no folder, holds nothing to judge. */
export function subfolderProblem(
    child: string,
    dir: string,
    label: string,
    pc: PcGameFolders,
): string | null {
    const named = `${label} in ${shown(dir, pc.homePath)}`;
    try {
        const real = pc.host.realFolder(child);
        if (real !== child || !isWithin(pc.host.ruleForm(real), pc.host.ruleForm(dir)))
            return `${shown(dir, pc.homePath)}: ${label} leads outside it`;
        if (!fs.statSync(child, { throwIfNoEntry: false })?.isDirectory()) return null;
    } catch (e) {
        /* Recovered: a subfolder that can't be followed or looked at is refused, with why */
        const detail = e instanceof UnreadablePath ? unreadableText(e, pc.homePath) : codeOf(e);
        return `${named} can't be checked (${detail})`;
    }
    const judged = judgeRunningFolder(child, pc);
    return judged.kind === 'refused' ? `${named}: ${judged.reason}` : null;
}
