import type fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import {
    declaredFiles,
    declaresFile,
    isReachableFolderName,
    patternsReachAnySubfolder,
    patternsNameTheirFiles,
    patternSubfolders,
    type PluginManifest,
} from '@mabelguide/sdk';
import {
    expandHome,
    judgeInputFolder,
    type InputFolderVerdict,
    subfolderIsGame,
    shown,
    UnreadablePath,
    unreadableText,
    type PcGameFolders,
} from './game-folders.js';
import { liveDisk, type FolderDisk } from './folder-disk.js';
import { judgeRunningFolder, subfolderProblem } from './running-folder.js';

const debug = createDebug('mabel:folders');

/*
 * The folders a game's inputs offer on this PC, for the cog and `extract-assets`: those that
 * exist, are game folders (SETTINGS-40..43) and hold the game's files. A folder leading elsewhere
 * (an SD card) isn't offered, and the cog says why; jobs read the real path.
 */

type InputLocation = PluginManifest['games'][number]['inputs'][number];

/* A Wine prefix's root (it holds `drive_c`, or `dosdevices` beside its registry) keeps Wine's
 * Credential Manager in its registry files (user.reg, system.reg, userdef.reg). Lutris's
 * default prefix is the game's own folder, so the folder stays buildable and those are left
 * out (SETTINGS-41). */
function isPrefixRoot(names: readonly string[]): boolean {
    const lower = names.map(n => n.toLowerCase());
    return (
        lower.includes('drive_c') ||
        (lower.includes('dosdevices') && lower.some(n => n.endsWith('.reg')))
    );
}

/** The most files one build hands a plugin's asset code (SETTINGS-52): every file is held open
 * for the whole job. A ROM folder here holds 319 (an N64 set with hacks); a full No-Intro N64 set
 * is about 1,100, a PS1 collection a few thousand tracks. */
export const MAX_INPUT_FILES = 4096;
/** The largest file a build hands a plugin's asset code from a location that names no file
 * types (SETTINGS-52): a game file, never a whole-disk image. It stops only a file over it, not
 * how much a plugin reads (SETTINGS-64 bounds that); what a plugin may read at all is the folder
 * rule (SETTINGS-40..43). */
export const MAX_INPUT_FILE_BYTES = 4 * 1024 ** 3;
/** The largest file from a location that names its file types (SETTINGS-52): a port's HD texture
 * pack in `mods/` (2 Ship 2 Harkinian's 4K pack is 22.6 GiB on the PC, refused at 4 GiB on
 * 2026-12-16). Only a plugin that says which files it wants gets files this big. */
export const MAX_TYPED_INPUT_FILE_BYTES = 64 * 1024 ** 3;

/** The most folders a `*` folder part may reach (FILES-25): each is judged by the folder rule
 * (a Steam-install walk) on the daemon's event loop, and a disc folder per game needs few. */
export const MAX_ANY_SUBFOLDERS = 256;

const gib = (bytes: number) => `${bytes / 1024 ** 3} GiB`;

/** A folder over a limit: the message names only the file, so it can go on a screen. */
export class InputLimitError extends Error {}

/* A folder's plain files (never links: one leading out of the folder isn't the game's), less a
 * prefix root's registry, and only those the location's patterns declare for it (`sub` is the
 * subfolder they name it by, '' for the picked folder itself, FILES-01..03). A named subfolder
 * that is no folder (`mods/x` with a file `mods`) holds no inputs; one that can't be listed
 * throws an UnreadablePath, whose full path stays out of what screens see. */
function filesIn(
    d: string,
    of: { sub: string; patterns: readonly string[] },
    disk: FolderDisk,
): string[] {
    const { sub, patterns } = of;
    const stat = disk.stat(d);
    if (!stat) return [];
    if (!stat.isDirectory()) {
        debug('%s is no folder: no inputs from it', d);
        return [];
    }
    let entries: readonly fs.Dirent[];
    try {
        entries = disk.entries(d);
    } catch (e) {
        throw new UnreadablePath(d, e instanceof Error && 'code' in e ? String(e.code) : String(e));
    }
    const prefix = isPrefixRoot(entries.map(e => e.name));
    return entries
        .filter(
            e =>
                e.isFile() &&
                declaresFile(patterns, sub, e.name) &&
                !(prefix && e.name.toLowerCase().endsWith('.reg')),
        )
        .map(e => path.join(d, e.name));
}

/* Over a limit the build is refused, never cut down to fit: a build from part of a folder
 * would wipe the maps the rest made. */
function checkLimits(files: readonly string[], typed: boolean, disk: FolderDisk): void {
    if (files.length > MAX_INPUT_FILES)
        throw new InputLimitError(
            `holds ${files.length} files to build from, more than ${MAX_INPUT_FILES}`,
        );
    const limit = typed ? MAX_TYPED_INPUT_FILE_BYTES : MAX_INPUT_FILE_BYTES;
    for (const f of files) {
        const stat = disk.stat(f);
        if (!stat) throw new UnreadablePath(f, 'ENOENT');
        if (stat.size <= limit) continue;
        throw new InputLimitError(
            typed
                ? `${path.basename(f)} is over ${gib(limit)}, too big for a game file`
                : `${path.basename(f)} is over ${gib(limit)}, too big for a plugin that doesn't say which files it reads there (naming their types or names in its manifest raises the limit to ${gib(MAX_TYPED_INPUT_FILE_BYTES)})`,
        );
    }
}

/* The real folders of `dir` that a `*` folder part reaches (FILES-24): never a
 * link (one leading out isn't the game's), never a name FILES-27 refuses, and, when the
 * folder rule is asked (`keep`), only those it offers as game folders: a refused one is left
 * out, not a reason to refuse the build. Over MAX_ANY_SUBFOLDERS of them is a limit, as for files. */
function anySubfolders(
    dir: string,
    keep: ((subdir: string) => boolean) | undefined,
    disk: FolderDisk,
): string[] {
    let entries: readonly fs.Dirent[];
    try {
        entries = disk.entries(dir);
    } catch (e) {
        const code = e instanceof Error && 'code' in e ? String(e.code) : String(e);
        /* Recovered: a folder that isn't there (or isn't a folder) holds no subfolders; any other
         * error is a folder that can't be read, said as such (FIRSTRUN-30) */
        if (code === 'ENOENT' || code === 'ENOTDIR') return [];
        throw new UnreadablePath(dir, code);
    }
    const subs = entries.filter(e => e.isDirectory() && isReachableFolderName(e.name));
    if (subs.length > MAX_ANY_SUBFOLDERS)
        throw new InputLimitError(
            `holds ${subs.length} folders to build from, more than ${MAX_ANY_SUBFOLDERS}`,
        );
    return subs.map(e => e.name).filter(n => keep?.(path.join(dir, n)) ?? true);
}

/** A picked folder's files, and those of the subfolders its patterns name (missing ones
 * skipped) or, for a `*` folder part, of each folder inside it that FILES-27 reaches (FILES-24), that
 * the patterns declare (FILES-01..03). `keep` is the folder rule for the `*` folders found:
 * without it every one is read, for a folder the player gave on the command line. Throws an
 * InputLimitError over MAX_INPUT_FILES, or over MAX_INPUT_FILE_BYTES (MAX_TYPED_INPUT_FILE_BYTES
 * when every pattern names a type or a name). */
export function folderInputs(
    dir: string,
    patterns: readonly string[],
    keep?: (subdir: string) => boolean,
    disk: FolderDisk = liveDisk,
): string[] {
    const files = folderFiles(dir, patterns, keep, disk);
    checkLimits(files, patternsNameTheirFiles(patterns), disk);
    return files;
}

/** The same files by name alone: no file is looked at and no limit on how many or how big (a
 * folder over MAX_ANY_SUBFOLDERS still throws an InputLimitError). For a search that only
 * names files and reads none. */
export function folderFiles(
    dir: string,
    patterns: readonly string[],
    keep?: (subdir: string) => boolean,
    disk: FolderDisk = liveDisk,
): string[] {
    /* a named folder takes only the patterns that name it: `*` reaches the real folders listed
     * here and no link, so a named link never gets a `*` pattern's files (FILES-25) */
    const named = patterns.filter(p => !p.startsWith('*/'));
    const any = new Set(patternsReachAnySubfolder(patterns) ? anySubfolders(dir, keep, disk) : []);
    const subs = new Set([...patternSubfolders(patterns), ...any]);
    const files = [
        ...filesIn(dir, { sub: '', patterns }, disk),
        ...[...subs].flatMap(s =>
            filesIn(path.join(dir, s), { sub: s, patterns: any.has(s) ? patterns : named }, disk),
        ),
    ].sort();
    return files;
}

const diskOf = (pc: PcGameFolders): FolderDisk => pc.disk ?? liveDisk;

/** The subfolders a location's files reach into, which the folder rule judges with it. */
export const locationSubfolders = (location: InputLocation): string[] =>
    patternSubfolders(declaredFiles(location));

/* a path that can't be looked at (no permission) is not there, as `existsSync` says */
function isThere(p: string, pc: PcGameFolders): boolean {
    try {
        return diskOf(pc).stat(p) !== undefined;
    } catch (e) {
        /* Recovered: not offered, so nothing is read from it */
        debug('%s: %s', p, e instanceof Error ? e.message : String(e));
        return false;
    }
}

/* the location's folders that exist here, each with its verdict; none while no folder may be
 * offered (FILES-19, said once for every plugin, not per folder) */
function judgedFolders(location: InputLocation, pc: PcGameFolders) {
    if (pc.buildFoldersProblem !== null) return [];
    return location.folders
        .filter(f => isThere(expandHome(f, pc.homePath), pc))
        .map(folder => ({
            folder,
            judged: judgeInputFolder(folder, locationSubfolders(location), pc),
        }));
}

/* the folder rule for the `*` folders a folder reaches: a manifest folder's by the game folders,
 * an agreed one's by staying inside it (GAMEDIR-06) */
const keepIn = (dir: string, agreed: boolean, pc: PcGameFolders) => (subdir: string) =>
    agreed
        ? subfolderProblem(subdir, dir, path.basename(subdir), pc) === null
        : subfolderIsGame(subdir, pc);

/** Whether the real folder `dir` holds a file the location takes: any file, when it names no
 * extensions. */
export function holdsInputs(
    location: InputLocation,
    dir: string,
    pc: PcGameFolders,
    agreed = false,
): boolean {
    /* a folder the PC found is offered only for files the plugin names, never for `*`: a plugin
     * declaring every file would be given any folder a program happens to run from (GAMEDIR-06) */
    if (agreed && !patternsNameTheirFiles(declaredFiles(location))) return false;
    try {
        const keep = keepIn(dir, agreed, pc);
        return folderInputs(dir, declaredFiles(location), keep, diskOf(pc)).length > 0;
    } catch (e) {
        /* Recovered: over a limit it holds inputs, too many: offered, so picking it says why */
        if (e instanceof InputLimitError) return true;
        /* offered still, so a build says why it can't read it (readableInputs) */
        debug('%s: %s', dir, e instanceof Error ? e.message : String(e));
        return false;
    }
}

/**
 * The folders to offer for one input location: the game folders that exist and hold a file it
 * takes, or, when none does (no files added yet), every one that exists, so a build can say
 * what's missing.
 */
export function offeredFolders(location: InputLocation, pc: PcGameFolders): string[] {
    const existing = judgedFolders(location, pc).flatMap(({ folder, judged }) =>
        judged.verdict === 'game' ? [{ folder, dir: judged.dir }] : [],
    );
    const holding = existing.filter(f => holdsInputs(location, f.dir, pc));
    return (holding.length > 0 ? holding : existing).map(f => f.folder);
}

/** The folders that exist but aren't offered, and why (SETTINGS-43). */
export function unofferedFolders(
    location: InputLocation,
    pc: PcGameFolders,
): Array<{ folder: string; reason: string }> {
    return judgedFolders(location, pc).flatMap(({ folder, judged }) =>
        judged.verdict === 'game' ? [] : [{ folder, reason: judged.reason }],
    );
}

/* the verdict on an offered folder of either kind: a manifest's `~/…` folder, or an agreed one by
 * its alias, which is judged as GAMEDIR-03..06 say. Anything else, a path a request carried
 * included, is never read (GAMEDIR-08). */
export function judgeOffered(
    folder: string,
    subfolders: readonly string[],
    pc: PcGameFolders,
): InputFolderVerdict {
    if (folder.startsWith('~/')) return judgeInputFolder(folder, subfolders, pc);
    const dir = folder.startsWith('@') ? pc.running?.resolve(folder) : null;
    if (dir === null || dir === undefined)
        return { verdict: 'forbidden', reason: 'that folder is not offered' };
    const judged = judgeRunningFolder(dir, pc);
    if (judged.kind === 'refused') return { verdict: 'forbidden', reason: judged.reason };
    const problems = subfolders.map(sub =>
        subfolderProblem(pc.host.join(judged.dir, sub), judged.dir, sub, pc),
    );
    const reason = problems.find(p => p !== null);
    return reason === undefined || reason === null
        ? { verdict: 'game', dir: judged.dir }
        : { verdict: 'forbidden', reason };
}

/** What a job reads from an offered folder: its real path, its files, and where each folder
 * they're listed from led when checked; or why a job may not read it. */
export interface ReadableInputs {
    dir: string;
    inputs: string[];
    checkedDirs: Record<string, string>;
    /** whether the location it was read from builds only some of the game's assets */
    partial: boolean;
}

/** An offered folder's real path (links followed) and files, or why a job may not read it. */
export function readableInputs(
    folder: string,
    location: InputLocation,
    pc: PcGameFolders,
): ReadableInputs | string {
    if (pc.buildFoldersProblem !== null) return pc.buildFoldersProblem;
    const subfolders = locationSubfolders(location);
    const judged = judgeOffered(folder, subfolders, pc);
    if (judged.verdict !== 'game') return judged.reason;
    const listed = [judged.dir, ...subfolders.map(s => path.join(judged.dir, s))];
    try {
        const inputs = folderInputs(
            judged.dir,
            declaredFiles(location),
            keepIn(judged.dir, folder.startsWith('@'), pc),
            diskOf(pc),
        );
        return {
            dir: judged.dir,
            inputs,
            /* a `*` folder is recorded as the real path the folder rule judged it at, not where
             * it leads now: one swapped for a link since then must fail the check at open */
            checkedDirs: Object.fromEntries(
                [...new Set([...listed, ...inputs.map(f => path.dirname(f))])].map(d => [
                    d,
                    listed.includes(d) ? pc.host.realFolder(d) : d,
                ]),
            ),
            partial: location.partial === true,
        };
    } catch (e) {
        /* Recovered: changed since it was judged (a permission taken away): said, not thrown at the route */
        debug('%s: %s', judged.dir, e instanceof Error ? e.message : String(e));
        return `${shown(judged.dir, pc.homePath)}: ${unreadableText(e, pc.homePath)}`;
    }
}

/** The first folder the plugin's manifest offers for a game here, with its files; why it may
 * not be read; or null when none is offered. */
export function offeredInputs(
    game: PluginManifest['games'][number],
    pc: PcGameFolders,
): (ReadableInputs & { folder: string }) | string | null {
    for (const location of game.inputs) {
        const [folder] = offeredFolders(location, pc);
        if (!folder) continue;
        const read = readableInputs(folder, location, pc);
        return typeof read === 'string' ? read : { ...read, folder };
    }
    return null;
}
