import crypto from 'node:crypto';
import { coveredBy } from './pattern-cover.js';
import type { RecordFile } from './running-folders.js';

/*
 * What the record of agreed and refused folders holds of the files an answer was for, and the
 * offer's id that holds them (docs/specs/game-folder.md, GAMEDIR-45, 48, 52). Split from
 * running-folders.ts, which holds the record itself.
 */

/* whether what an answer recorded holds every pattern given (GAMEDIR-51: a recorded pattern that
 * matches a declared one holds it) */
export const coversPatterns = (patterns: readonly string[], recorded: readonly string[]): boolean =>
    patterns.every(p => coveredBy(p, recorded));

/** The files recorded for a folder in one of the record's file tables; undefined when none were. */
export function recordedFiles(
    all: RecordFile['files'],
    at: string,
    dir: string,
): string[] | undefined {
    const byFolder = Object.hasOwn(all, at) ? all[at] : undefined;
    return byFolder !== undefined && Object.hasOwn(byFolder, dir) ? byFolder[dir] : undefined;
}

/** A file table with `dir` recorded for `patterns`; the other kept folders keep theirs, and a
 * folder no longer kept has none. */
export function filesWith(
    all: RecordFile['files'],
    at: string,
    yes: { kept: readonly string[]; dir: string; patterns: string[] },
): RecordFile['files'] {
    const entries = yes.kept.flatMap((d): [string, string[]][] => {
        const files = d === yes.dir ? yes.patterns : recordedFiles(all, at, d);
        /* a folder with no entry stays without one: an older answer with no files is read as such */
        return files === undefined ? [] : [[d, files]];
    });
    return { ...all, [at]: Object.fromEntries(entries) };
}

/** What an offer's id holds: the folder and every file it lists, so an answer is for those and for
 * no others (GAMEDIR-48). */
export const idOf = (seed: string, dir: string, patterns: readonly string[]): string =>
    crypto
        .createHash('sha256')
        .update(`${seed}\0${dir}\0${JSON.stringify(patterns)}`)
        .digest('hex')
        .slice(0, 32);

/** The record without what it holds for the games `mine` picks (a plugin's, or a game's). */
export function without(file: RecordFile, mine: (key: string) => boolean): RecordFile {
    const drop = <T>(record: Record<string, T>) =>
        Object.fromEntries(Object.entries(record).filter(([key]) => !mine(key)));
    return {
        agreed: drop(file.agreed),
        declined: drop(file.declined),
        files: drop(file.files),
        declinedFiles: drop(file.declinedFiles),
    };
}
