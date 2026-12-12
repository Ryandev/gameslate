import fs from 'node:fs';
import path from 'node:path';
import type { PluginManifest } from '@gameslate/sdk';
import { expandHome, judgeInputFolder, type PcGameFolders } from './game-folders.js';

/*
 * The folders a game's inputs offer on this PC, for the cog and `extract-assets`: those that
 * exist, are game folders (SETTINGS-40..43) and hold the game's files. A folder leading elsewhere
 * (an SD card) isn't offered, and the cog says why; jobs read the real path.
 */

type InputLocation = PluginManifest['games'][number]['inputs'][number];

/** A picked folder's files, and those of the subfolders its plugin names (missing ones skipped). */
export function folderInputs(dir: string, subfolders: readonly string[]): string[] {
    const filesIn = (d: string) =>
        fs.existsSync(d)
            ? fs
                  .readdirSync(d, { withFileTypes: true })
                  .filter(e => e.isFile())
                  .map(e => path.join(d, e.name))
            : [];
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
    const files = folderInputs(dir, location.subfolders ?? []);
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

/** An offered folder's real path (links followed) and files, or why a job may not read it. */
export function readableInputs(
    folder: string,
    location: InputLocation,
    pc: PcGameFolders,
): { dir: string; inputs: string[] } | string {
    const judged = judgeInputFolder(folder, location.subfolders ?? [], pc);
    if (judged.verdict !== 'game') return judged.reason;
    return { dir: judged.dir, inputs: folderInputs(judged.dir, location.subfolders ?? []) };
}

/** The first folder the plugin's manifest offers for a game here, with its files; why it may
 * not be read; or null when none is offered. */
export function offeredInputs(
    game: PluginManifest['games'][number],
    pc: PcGameFolders,
): { dir: string; inputs: string[] } | string | null {
    for (const location of game.inputs) {
        const [folder] = offeredFolders(location, pc);
        if (folder) return readableInputs(folder, location, pc);
    }
    return null;
}
