import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import type { PluginManifest } from '@gameslate/sdk';
import {
    expandHome,
    judgeInputFolder,
    realFolder,
    shown,
    UnreadablePath,
    unreadableText,
    type PcGameFolders,
} from './game-folders.js';

const debug = createDebug('gameslate:folders');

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

/* A folder's plain files (never links), less a prefix root's registry. A named subfolder that
 * is no folder (`subfolders: ["user.reg"]`) holds no inputs; one that can't be listed throws an
 * UnreadablePath, whose full path stays out of what screens see. */
function filesIn(d: string): string[] {
    const stat = fs.statSync(d, { throwIfNoEntry: false });
    if (!stat) return [];
    if (!stat.isDirectory()) {
        debug('%s is no folder: no inputs from it', d);
        return [];
    }
    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(d, { withFileTypes: true });
    } catch (e) {
        throw new UnreadablePath(d, e instanceof Error && 'code' in e ? String(e.code) : String(e));
    }
    const prefix = isPrefixRoot(entries.map(e => e.name));
    return entries
        .filter(e => e.isFile() && !(prefix && e.name.toLowerCase().endsWith('.reg')))
        .map(e => path.join(d, e.name));
}

/** A picked folder's files, and those of the subfolders its plugin names (missing ones skipped). */
export function folderInputs(dir: string, subfolders: readonly string[]): string[] {
    return [dir, ...subfolders.map(s => path.join(dir, s))].flatMap(filesIn).sort();
}

/* the location's folders that exist here, each with its verdict */
function judgedFolders(location: InputLocation, pc: PcGameFolders) {
    return location.folders
        .filter(f => fs.existsSync(expandHome(f, pc.home)))
        .map(folder => ({
            folder,
            judged: judgeInputFolder(folder, location.subfolders ?? [], pc),
        }));
}

/** Whether the real folder `dir` holds a file the location takes: any file, when it names no
 * extensions. */
function holdsInputs(location: InputLocation, dir: string): boolean {
    let files: string[];
    try {
        files = folderInputs(dir, location.subfolders ?? []);
    } catch (e) {
        /* offered still, so a build says why it can't read it (readableInputs) */
        debug('%s: %s', dir, e instanceof Error ? e.message : String(e));
        return false;
    }
    const takes = location.extensions;
    return takes
        ? files.some(f => takes.includes(path.extname(f).toLowerCase()))
        : files.length > 0;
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
    const holding = existing.filter(f => holdsInputs(location, f.dir));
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

/** What a job reads from an offered folder: its real path, its files, and where each folder
 * they're listed from led when checked; or why a job may not read it. */
export interface ReadableInputs {
    dir: string;
    inputs: string[];
    checkedDirs: Record<string, string>;
}

/** An offered folder's real path (links followed) and files, or why a job may not read it. */
export function readableInputs(
    folder: string,
    location: InputLocation,
    pc: PcGameFolders,
): ReadableInputs | string {
    const subfolders = location.subfolders ?? [];
    const judged = judgeInputFolder(folder, subfolders, pc);
    if (judged.verdict !== 'game') return judged.reason;
    const listed = [judged.dir, ...subfolders.map(s => path.join(judged.dir, s))];
    try {
        return {
            dir: judged.dir,
            inputs: folderInputs(judged.dir, subfolders),
            checkedDirs: Object.fromEntries(listed.map(d => [d, realFolder(d)])),
        };
    } catch (e) {
        /* changed since it was judged (a permission taken away): said, not thrown at the route */
        debug('%s: %s', judged.dir, e instanceof Error ? e.message : String(e));
        return `${shown(judged.dir, pc.home)}: ${unreadableText(e, pc.home)}`;
    }
}

/** The first folder the plugin's manifest offers for a game here, with its files; why it may
 * not be read; or null when none is offered. */
export function offeredInputs(
    game: PluginManifest['games'][number],
    pc: PcGameFolders,
): ReadableInputs | string | null {
    for (const location of game.inputs) {
        const [folder] = offeredFolders(location, pc);
        if (folder) return readableInputs(folder, location, pc);
    }
    return null;
}
